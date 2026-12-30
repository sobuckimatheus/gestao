/**
 * Tela de uma conta: campanhas, conjuntos e anuncios, com o painel da IA.
 *
 * Server Component busca os dados; a parte interativa (analise e instrucao)
 * vive em AssistenteIA, que e Client Component.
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
import { getInsights, summarize, formatUnits, type DatePreset } from '@/lib/meta/insights';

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

/** Métrica consolidada por id de objeto, para casar com a estrutura. */
function porId(rows: Awaited<ReturnType<typeof getInsights>>) {
  const mapa = new Map<string, { spend: number; clicks: number; impressions: number }>();
  for (const r of rows) {
    const id = r.ad_id ?? r.adset_id ?? r.campaign_id;
    if (!id) continue;
    const atual = mapa.get(id) ?? { spend: 0, clicks: 0, impressions: 0 };
    mapa.set(id, {
      spend: atual.spend + Number(r.spend || 0),
      clicks: atual.clicks + Number(r.clicks || 0),
      impressions: atual.impressions + Number(r.impressions || 0),
    });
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
  let metricas = new Map<string, { spend: number; clicks: number; impressions: number }>();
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
    metricas = porId([...insCamp, ...insAdset, ...insAd]);
    resumo = summarize(insCamp);
  } catch (e) {
    erro = e instanceof MetaApiError ? `[${e.code}] ${e.message}` : String(e);
  }

  const moeda = conta?.currency ?? 'BRL';

  function Metrica({ id: objId }: { id: string }) {
    const m = metricas.get(objId);
    if (!m || m.spend === 0) return <span className="sem-dado">sem gasto no período</span>;
    return (
      <span className="mini mono">
        {formatUnits(m.spend, moeda)} · {m.clicks} cliques · {m.impressions} impr.
      </span>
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
              <span className="n">{resumo.roas?.toFixed(2) ?? '—'}</span>
              <span className="l">ROAS</span>
            </div>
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
              <div>
                <span className="camp-nome">{c.name}</span>
                <div className="mini">
                  <Chip status={c.effective_status} /> · {objetivoPt(c.objective)}
                  {v && ` · ${v.tipo === 'diaria' ? 'diária' : 'total'} ${formatCurrency(v.valor, moeda)}`}
                </div>
              </div>
              <Metrica id={c.id} />
            </div>

            {meus.map((a) => {
              const anunciosDoConjunto = anuncios.filter((ad) => ad.adset_id === a.id);
              const va = verba(a);

              return (
                <div className="conj" key={a.id}>
                  <div className="conj-head">
                    <div>
                      <span className="conj-nome">{a.name}</span>
                      <div className="mini">
                        <Chip status={a.effective_status} />
                        {va && ` · ${va.tipo === 'diaria' ? 'diária' : 'total'} ${formatCurrency(va.valor, moeda)}`}
                        {a.optimization_goal && ` · ${a.optimization_goal}`}
                      </div>
                    </div>
                    <Metrica id={a.id} />
                  </div>

                  {anunciosDoConjunto.map((ad) => (
                    <div className="anuncio" key={ad.id}>
                      <div>
                        <span>{ad.name}</span>
                        <div className="mini">
                          <Chip status={ad.effective_status} />
                        </div>
                      </div>
                      <Metrica id={ad.id} />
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
