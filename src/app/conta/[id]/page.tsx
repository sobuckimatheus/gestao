/**
 * Tela de uma conta: campanhas, conjuntos e anuncios, com o painel da IA.
 *
 * Server Component busca os dados; a parte interativa (analise, instrucao e
 * criativos) vive em AssistenteIA, que e Client Component.
 */

import Link from 'next/link';
import { getAdAccount } from '@/lib/meta/accounts';
import { formatCurrency } from '@/lib/meta/balance';
import {
  listCampaigns,
  listAdSets,
  listAds,
  statusPt,
  objetivoPt,
  verba,
  type Campaign,
  type AdSet,
  type Ad,
} from '@/lib/meta/structure';
import {
  getInsights,
  summarize,
  formatUnits,
  resultadoPrincipal,
  type DatePreset,
  type InsightRow,
} from '@/lib/meta/insights';
import { MetaApiError } from '@/lib/meta/client';
import AssistenteIA from './AssistenteIA';

export const dynamic = 'force-dynamic';

const PERIODOS: Array<{ v: DatePreset; r: string }> = [
  { v: 'today', r: 'Hoje' },
  { v: 'yesterday', r: 'Ontem' },
  { v: 'last_7d', r: '7 dias' },
  { v: 'last_14d', r: '14 dias' },
  { v: 'last_30d', r: '30 dias' },
  { v: 'this_month', r: 'Este mês' },
];

/** Indexa as linhas de insight por id de objeto, para casar com a estrutura. */
function indexar(rows: InsightRow[]): Map<string, InsightRow> {
  const mapa = new Map<string, InsightRow>();
  for (const r of rows) {
    const id = r.ad_id ?? r.adset_id ?? r.campaign_id;
    if (id) mapa.set(id, r);
  }
  return mapa;
}

function Chip({ status }: { status: string }) {
  const ativo = status === 'ACTIVE';
  const ruim = ['DISAPPROVED', 'WITH_ISSUES', 'PENDING_BILLING_INFO'].includes(status);
  return (
    <span className={`selo ${ativo ? 'ativa' : ruim ? 'parada' : 'neutro'}`}>
      {statusPt(status)}
    </span>
  );
}

/** "cliques no link" -> "clique no link". Rotulo de custo fica no singular. */
function singular(r: string): string {
  if (r === 'cliques no link') return 'clique';
  if (r === 'compras') return 'compra';
  if (r === 'leads') return 'lead';
  if (r === 'conversas') return 'conversa';
  if (r === 'engajamentos') return 'engaj.';
  if (r === 'instalações') return 'instalação';
  return r.replace(/s$/, '');
}

function maiuscula(r: string): string {
  return r.charAt(0).toUpperCase() + r.slice(1);
}

/** Uma celula da grade. Valor ausente vira travessao, nunca zero. */
function Cel({ r, v }: { r: string; v: string | null }) {
  return (
    <div className="cel">
      <span className="cel-v mono">{v ?? '—'}</span>
      <span className="cel-r">{r}</span>
    </div>
  );
}

export default async function ContaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ p?: string; ativos?: string }>;
}) {
  const { id } = await params;
  const { p, ativos } = await searchParams;
  const preset = (p ?? 'last_7d') as DatePreset;
  const soAtivos = ativos === '1';

  let conta: Awaited<ReturnType<typeof getAdAccount>> | null = null;
  let campanhas: Campaign[] = [];
  let conjuntos: AdSet[] = [];
  let anuncios: Ad[] = [];
  let metricas = new Map<string, InsightRow>();
  let resumo: ReturnType<typeof summarize> | null = null;
  let erro: string | null = null;

  try {
    const [c, camp, conj, ads, insCamp, insAdset, insAd] = await Promise.all([
      getAdAccount(id),
      listCampaigns(id, { apenasAtivos: soAtivos }),
      listAdSets(id, { apenasAtivos: soAtivos, deConta: true }),
      listAds(id, { apenasAtivos: soAtivos, deConta: true }),
      getInsights(id, { level: 'campaign', datePreset: preset }),
      getInsights(id, { level: 'adset', datePreset: preset }),
      getInsights(id, { level: 'ad', datePreset: preset }),
    ]);
    conta = c;
    campanhas = camp;
    conjuntos = conj;
    anuncios = ads;
    metricas = indexar([...insCamp, ...insAdset, ...insAd]);
    resumo = summarize(insCamp);
  } catch (e) {
    erro = e instanceof MetaApiError ? `[${e.code}] ${e.message}` : String(e);
  }

  const moeda = conta?.currency ?? 'BRL';
  const objetivoDe = new Map(campanhas.map((c) => [c.id, c.objective]));

  /** Grade de métricas de um objeto. Objetivo define o custo por resultado. */
  function Grade({ objId, objetivo }: { objId: string; objetivo?: string }) {
    const r = metricas.get(objId);
    if (!r || Number(r.spend || 0) === 0) {
      return <div className="sem-dado">sem gasto no período</div>;
    }

    const res = resultadoPrincipal(r, objetivo);
    const num = (v?: string) => (v ? Number(v) : null);
    const cpc = num(r.cpc);
    const cpm = num(r.cpm);
    const ctr = num(r.ctr);
    const custoLink = num(r.cost_per_inline_link_click);

    // Em campanha de trafego o resultado JA e o clique no link. Repetir a
    // coluna gastaria espaco dizendo a mesma coisa duas vezes.
    const resEhLink = res?.rotulo === 'cliques no link';

    return (
      <div className="grade">
        <Cel r="Gasto" v={formatUnits(Number(r.spend), moeda)} />
        {res && (
          <>
            <Cel
              r={`Custo / ${singular(res.rotulo)}`}
              v={res.custo !== null ? formatUnits(res.custo, moeda) : null}
            />
            <Cel r={maiuscula(res.rotulo)} v={String(res.quantidade)} />
          </>
        )}
        {!resEhLink && (
          <>
            <Cel r="Cliques link" v={r.inline_link_clicks ?? null} />
            <Cel
              r="Custo / clique"
              v={custoLink !== null ? formatUnits(custoLink, moeda) : null}
            />
          </>
        )}
        <Cel r="CPC" v={cpc !== null ? formatUnits(cpc, moeda) : null} />
        <Cel r="CPM" v={cpm !== null ? formatUnits(cpm, moeda) : null} />
        <Cel r="CTR" v={ctr !== null ? `${ctr.toFixed(2)}%` : null} />
        <Cel r="Impressões" v={r.impressions ? Number(r.impressions).toLocaleString('pt-BR') : null} />
      </div>
    );
  }

  return (
    <main className="wrap">
      <header className="head">
        <div>
          <Link href="/" className="voltar">
            ← Todas as contas
          </Link>
          <h1>{conta?.name ?? id}</h1>
          <p className="sub mono">{id}</p>
        </div>
        {resumo && (
          <div className="counts">
            <div className="count">
              <span className="n">{formatUnits(resumo.spend, moeda)}</span>
              <span className="l">Gasto</span>
            </div>
            <div className="count">
              <span className="n">{resumo.clicks}</span>
              <span className="l">Cliques</span>
            </div>
            <div className="count">
              <span className="n">{resumo.cpc ? formatUnits(resumo.cpc, moeda) : '—'}</span>
              <span className="l">CPC</span>
            </div>
            <div className="count">
              <span className="n">{resumo.ctr ? `${resumo.ctr.toFixed(2)}%` : '—'}</span>
              <span className="l">CTR</span>
            </div>
            <a className="sair" href="/sair">
              Sair
            </a>
          </div>
        )}
      </header>

      <nav className="filtros">
        {PERIODOS.map((x) => (
          <Link
            key={x.v}
            href={`/conta/${id}?p=${x.v}${soAtivos ? '&ativos=1' : ''}`}
            className={`filtro ${preset === x.v ? 'on' : ''}`}
          >
            {x.r}
          </Link>
        ))}
        <Link
          href={`/conta/${id}?p=${preset}${soAtivos ? '' : '&ativos=1'}`}
          className={`filtro ${soAtivos ? 'on' : ''}`}
        >
          {soAtivos ? '✓ Só ativos' : 'Só ativos'}
        </Link>
      </nav>

      {erro && (
        <div className="aviso-box erro">
          <h3>A Meta recusou a consulta</h3>
          <p className="mono">{erro}</p>
        </div>
      )}

      {conta && <AssistenteIA accountId={id} contaNome={conta.name} preset={preset} />}

      {campanhas.length === 0 && !erro && (
        <div className="aviso-box">
          <h3>Nenhuma campanha {soAtivos ? 'ativa' : ''}</h3>
          <p>
            {soAtivos
              ? 'Remova o filtro de ativos para ver campanhas pausadas.'
              : 'Esta conta não tem campanhas ativas ou pausadas no momento.'}
          </p>
        </div>
      )}

      {campanhas.map((c) => {
        const meus = conjuntos.filter((a) => a.campaign_id === c.id);
        const v = verba(c);

        return (
          <section className="camp" key={c.id}>
            <div className="camp-head">
              <div className="camp-id">
                <span className="camp-nome">{c.name}</span>
                <div className="mini">
                  <Chip status={c.effective_status} /> · {objetivoPt(c.objective)}
                  {v &&
                    ` · ${v.tipo === 'diaria' ? 'diária' : 'total'} ${formatCurrency(v.valor, moeda)}`}
                </div>
              </div>
              <Grade objId={c.id} objetivo={c.objective} />
            </div>

            {meus.map((a) => {
              const anunciosDoConjunto = anuncios.filter((ad) => ad.adset_id === a.id);
              const va = verba(a);
              const objetivo = objetivoDe.get(a.campaign_id);

              return (
                <div className="conj" key={a.id}>
                  <div className="conj-head">
                    <div className="camp-id">
                      <span className="conj-nome">{a.name}</span>
                      <div className="mini">
                        <Chip status={a.effective_status} />
                        {va &&
                          ` · ${va.tipo === 'diaria' ? 'diária' : 'total'} ${formatCurrency(va.valor, moeda)}`}
                        {a.optimization_goal && ` · ${a.optimization_goal}`}
                      </div>
                    </div>
                    <Grade objId={a.id} objetivo={objetivo} />
                  </div>

                  {anunciosDoConjunto.map((ad) => (
                    <div className="anuncio" key={ad.id}>
                      <div className="ad-id">
                        {ad.creative?.thumbnail_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            className="thumb"
                            src={ad.creative.thumbnail_url}
                            alt=""
                            loading="lazy"
                          />
                        ) : (
                          <span className="thumb vazio">
                            {ad.creative?.object_type === 'VIDEO' ? '▶' : '—'}
                          </span>
                        )}
                        <div>
                          <span className="ad-nome">{ad.name}</span>
                          <div className="mini">
                            <Chip status={ad.effective_status} />
                            {ad.creative?.object_type && ` · ${ad.creative.object_type}`}
                          </div>
                        </div>
                      </div>
                      <Grade objId={ad.id} objetivo={objetivo} />
                    </div>
                  ))}
                </div>
              );
            })}
          </section>
        );
      })}
    </main>
  );
}
