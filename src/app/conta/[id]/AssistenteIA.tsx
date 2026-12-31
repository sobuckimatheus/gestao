'use client';

/**
 * Painel da IA: analisa a conta, interpreta instrucoes e le criativos.
 *
 * Os botoes dizem "Montar plano" e "Preparar anuncio", nao "Aplicar" nem
 * "Subir". Enquanto a escrita na Meta nao estiver liberada, a IA propoe e a
 * pessoa executa — e a interface precisa deixar isso obvio.
 */

import { useRef, useState } from 'react';
import type { PlanoAlteracao, PlanoCriativo } from '@/lib/ia/analise';

type Aba = 'analise' | 'instrucao' | 'criativos';

const MAX_ARQUIVOS = 6;

export default function AssistenteIA({
  accountId,
  contaNome,
  preset,
}: {
  accountId: string;
  contaNome: string;
  preset: string;
}) {
  const [aba, setAba] = useState<Aba>('analise');
  const [texto, setTexto] = useState('');
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [previas, setPrevias] = useState<Record<string, string>>({});
  const [sobre, setSobre] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [analise, setAnalise] = useState<string | null>(null);
  const [plano, setPlano] = useState<PlanoAlteracao | null>(null);
  const [planoCriativo, setPlanoCriativo] = useState<PlanoCriativo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function limpar() {
    setErro(null);
    setAnalise(null);
    setPlano(null);
    setPlanoCriativo(null);
  }

  function trocarAba(nova: Aba) {
    setAba(nova);
    setTexto('');
    limpar();
  }

  function adicionar(novos: FileList | null) {
    if (!novos) return;
    const lista = [...arquivos, ...Array.from(novos)].slice(0, MAX_ARQUIVOS);
    setArquivos(lista);

    // Prévia só de imagem; vídeo mostra ícone.
    for (const f of lista) {
      if (f.type.startsWith('image/') && !previas[f.name]) {
        const url = URL.createObjectURL(f);
        setPrevias((p) => ({ ...p, [f.name]: url }));
      }
    }
  }

  function remover(nome: string) {
    setArquivos((a) => a.filter((f) => f.name !== nome));
    setPrevias((p) => {
      if (p[nome]) URL.revokeObjectURL(p[nome]);
      const { [nome]: _, ...resto } = p;
      return resto;
    });
  }

  async function enviarJson(rota: string, corpo: Record<string, unknown>) {
    setCarregando(true);
    limpar();
    try {
      const res = await fetch(rota, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: accountId, preset, ...corpo }),
      });
      const dados = await res.json();
      if (!res.ok) {
        setErro(dados.error ?? `Falhou com status ${res.status}`);
        return;
      }
      if (dados.analise) setAnalise(dados.analise);
      if (dados.plano) setPlano(dados.plano);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha na requisição');
    } finally {
      setCarregando(false);
    }
  }

  async function enviarCriativos() {
    setCarregando(true);
    limpar();
    try {
      const fd = new FormData();
      fd.set('account', accountId);
      fd.set('preset', preset);
      fd.set('instrucao', texto);
      for (const f of arquivos) fd.append('arquivos', f);

      const res = await fetch('/api/ia/criativos', { method: 'POST', body: fd });
      const dados = await res.json();
      if (!res.ok) {
        setErro(dados.error ?? `Falhou com status ${res.status}`);
        return;
      }
      setPlanoCriativo(dados.plano);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha no envio');
    } finally {
      setCarregando(false);
    }
  }

  return (
    <section className="ia">
      <div className="ia-abas">
        {(
          [
            ['analise', 'Analisar'],
            ['instrucao', 'Dar instrução'],
            ['criativos', 'Criativos'],
          ] as Array<[Aba, string]>
        ).map(([v, r]) => (
          <button
            key={v}
            className={`ia-aba ${aba === v ? 'on' : ''}`}
            onClick={() => trocarAba(v)}
            type="button"
          >
            {r}
          </button>
        ))}
      </div>

      {aba === 'analise' && (
        <div className="ia-corpo">
          <textarea
            className="ia-campo"
            rows={2}
            placeholder={`Pergunte algo sobre ${contaNome}, ou deixe vazio para uma análise geral do período.`}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
          <button
            className="ia-botao"
            disabled={carregando}
            onClick={() => enviarJson('/api/ia/analise', { pergunta: texto || undefined })}
            type="button"
          >
            {carregando ? 'Analisando…' : 'Analisar desempenho'}
          </button>
        </div>
      )}

      {aba === 'instrucao' && (
        <div className="ia-corpo">
          <textarea
            className="ia-campo"
            rows={3}
            placeholder="Ex.: pausa o conjunto que está com CPA acima de 30 reais e sobe 20% da verba no que está vendendo melhor."
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
          <div className="ia-linha">
            <button
              className="ia-botao"
              disabled={carregando || !texto.trim()}
              onClick={() => enviarJson('/api/ia/instrucao', { instrucao: texto })}
              type="button"
            >
              {carregando ? 'Montando…' : 'Montar plano'}
            </button>
            <span className="ia-nota">A IA monta o plano. Nada é alterado na Meta.</span>
          </div>
        </div>
      )}

      {aba === 'criativos' && (
        <div className="ia-corpo">
          <div
            className={`drop ${sobre ? 'sobre' : ''}`}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setSobre(true);
            }}
            onDragLeave={() => setSobre(false)}
            onDrop={(e) => {
              e.preventDefault();
              setSobre(false);
              adicionar(e.dataTransfer.files);
            }}
          >
            <span className="drop-titulo">Arraste os criativos ou clique para escolher</span>
            <span className="drop-dica">
              Imagem ou vídeo, até {MAX_ARQUIVOS} arquivos de 5 MB. A IA analisa as imagens.
            </span>
          </div>

          <input
            ref={inputRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/quicktime"
            hidden
            onChange={(e) => {
              adicionar(e.target.files);
              e.target.value = '';
            }}
          />

          {arquivos.length > 0 && (
            <div className="arquivos">
              {arquivos.map((f) => (
                <div className="arq" key={f.name}>
                  {previas[f.name] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={previas[f.name]} alt="" />
                  ) : (
                    <span className="arq-icone">▶</span>
                  )}
                  <button
                    className="arq-tirar"
                    onClick={() => remover(f.name)}
                    type="button"
                    aria-label={`Tirar ${f.name}`}
                  >
                    ×
                  </button>
                  <span className="arq-nome">{f.name}</span>
                </div>
              ))}
            </div>
          )}

          <textarea
            className="ia-campo"
            style={{ marginTop: 14 }}
            rows={2}
            placeholder="Ex.: subir esses criativos no conjunto Floripa e São José, público de mulheres 25-45."
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />

          <div className="ia-linha">
            <button
              className="ia-botao"
              disabled={carregando || arquivos.length === 0 || !texto.trim()}
              onClick={enviarCriativos}
              type="button"
            >
              {carregando ? 'Preparando…' : 'Preparar anúncio'}
            </button>
            <span className="ia-nota">
              A IA analisa e monta o anúncio. O envio para a Meta entra quando o acesso de escrita
              for liberado.
            </span>
          </div>
        </div>
      )}

      {erro && (
        <div className="ia-erro">
          <strong>Não deu para continuar.</strong> {erro}
        </div>
      )}

      {analise && <div className="ia-saida">{analise}</div>}

      {plano && (
        <div className="ia-saida">
          <p className="plano-entendi">{plano.entendi}</p>

          {plano.passos.length > 0 && (
            <ol className="plano-passos">
              {plano.passos.map((p, i) => (
                <li key={i}>
                  <span className="plano-acao">{p.acao}</span> — {p.alvo}
                  {p.alvoId && <span className="plano-id mono"> {p.alvoId}</span>}
                  {p.de && p.para && (
                    <div className="plano-mudanca mono">
                      {p.de} → {p.para}
                    </div>
                  )}
                  <div className="plano-motivo">{p.motivo}</div>
                </li>
              ))}
            </ol>
          )}

          <Listas faltou={plano.faltou} avisos={plano.avisos} />

          <p className="plano-rodape">
            Aplique no Gerenciador de Anúncios. A execução automática entra quando a Meta liberar o
            acesso de escrita.
          </p>
        </div>
      )}

      {planoCriativo && (
        <div className="ia-saida">
          {planoCriativo.criativos.map((c, i) => (
            <div className="cri-bloco" key={i}>
              <strong className="mono">{c.arquivo}</strong>
              <p className="cri-desc">{c.descricao}</p>
              {c.observacoes.length > 0 && (
                <ul className="cri-obs">
                  {c.observacoes.map((o, j) => (
                    <li key={j}>{o}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}

          <div className="cri-campo">
            <span className="cri-rot">Conjunto de destino</span>
            <div>
              {planoCriativo.destino.conjunto}
              {planoCriativo.destino.conjuntoId && (
                <span className="plano-id mono"> {planoCriativo.destino.conjuntoId}</span>
              )}
            </div>
            <div className="plano-motivo">{planoCriativo.destino.motivo}</div>
          </div>

          <div className="cri-campo">
            <span className="cri-rot">Texto principal</span>
            <div className="cri-copy">{planoCriativo.copy.texto}</div>
          </div>

          {planoCriativo.copy.titulo && (
            <div className="cri-campo">
              <span className="cri-rot">Título</span>
              <div className="cri-copy">{planoCriativo.copy.titulo}</div>
            </div>
          )}

          {planoCriativo.copy.descricao && (
            <div className="cri-campo">
              <span className="cri-rot">Descrição</span>
              <div className="cri-copy">{planoCriativo.copy.descricao}</div>
            </div>
          )}

          {planoCriativo.copy.cta && (
            <div className="cri-campo">
              <span className="cri-rot">Botão</span>
              <div className="cri-copy">{planoCriativo.copy.cta}</div>
            </div>
          )}

          <Listas faltou={planoCriativo.faltou} avisos={planoCriativo.avisos} />

          <p className="plano-rodape">
            Crie o anúncio no Gerenciador com este material. O envio automático entra quando a Meta
            liberar o acesso de escrita.
          </p>
        </div>
      )}
    </section>
  );
}

function Listas({ faltou, avisos }: { faltou: string[]; avisos: string[] }) {
  return (
    <>
      {faltou.length > 0 && (
        <div className="plano-bloco faltou">
          <strong>Preciso saber antes:</strong>
          <ul>
            {faltou.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      {avisos.length > 0 && (
        <div className="plano-bloco avisos">
          <strong>Atenção:</strong>
          <ul>
            {avisos.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
