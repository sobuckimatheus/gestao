'use client';

/**
 * Painel da IA: analisa a conta e interpreta instrucoes.
 *
 * O botao de instrucao diz "Montar plano", nao "Aplicar". Enquanto a escrita
 * na Meta nao estiver liberada, a IA propoe e a pessoa executa — e a
 * interface precisa deixar isso obvio, nao escondido numa nota de rodape.
 */

import { useState } from 'react';
import type { PlanoAlteracao } from '@/lib/ia/analise';

type Aba = 'analise' | 'instrucao';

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
  const [carregando, setCarregando] = useState(false);
  const [analise, setAnalise] = useState<string | null>(null);
  const [plano, setPlano] = useState<PlanoAlteracao | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function chamar(rota: string, corpo: Record<string, unknown>) {
    setCarregando(true);
    setErro(null);
    setAnalise(null);
    setPlano(null);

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

  return (
    <section className="ia">
      <div className="ia-abas">
        <button
          className={`ia-aba ${aba === 'analise' ? 'on' : ''}`}
          onClick={() => setAba('analise')}
          type="button"
        >
          Analisar
        </button>
        <button
          className={`ia-aba ${aba === 'instrucao' ? 'on' : ''}`}
          onClick={() => setAba('instrucao')}
          type="button"
        >
          Dar instrução
        </button>
      </div>

      {aba === 'analise' ? (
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
            onClick={() => chamar('/api/ia/analise', { pergunta: texto || undefined })}
            type="button"
          >
            {carregando ? 'Analisando…' : 'Analisar desempenho'}
          </button>
        </div>
      ) : (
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
              onClick={() => chamar('/api/ia/instrucao', { instrucao: texto })}
              type="button"
            >
              {carregando ? 'Montando…' : 'Montar plano'}
            </button>
            <span className="ia-nota">A IA monta o plano. Nada é alterado na Meta.</span>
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

          {plano.faltou.length > 0 && (
            <div className="plano-bloco faltou">
              <strong>Preciso saber antes:</strong>
              <ul>
                {plano.faltou.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </div>
          )}

          {plano.avisos.length > 0 && (
            <div className="plano-bloco avisos">
              <strong>Atenção:</strong>
              <ul>
                {plano.avisos.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
          )}

          <p className="plano-rodape">
            Aplique no Gerenciador de Anúncios. A execução automática entra quando a Meta liberar o
            acesso de escrita.
          </p>
        </div>
      )}
    </section>
  );
}
