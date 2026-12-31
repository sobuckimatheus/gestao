/**
 * Analise de campanhas e interpretacao de instrucoes, com Claude.
 *
 * Duas regras moldam este modulo:
 *
 * 1. A IA so fala sobre numeros que vieram da Meta nesta chamada. Ela recebe
 *    os dados prontos e e instruida a nao estimar o que falta — metrica
 *    inventada em painel de midia vira decisao de verba errada.
 *
 * 2. Nenhuma saida daqui altera nada. Para pedidos de mudanca, a IA devolve
 *    um PLANO descrito, que a pessoa aplica. Enquanto a escrita na Meta nao
 *    estiver liberada e revisada, e assim que tem de ser.
 */

import Anthropic from '@anthropic-ai/sdk';
import type { Campaign, AdSet } from '@/lib/meta/structure';
import type { InsightRow, InsightSummary } from '@/lib/meta/insights';

const MODELO = 'claude-opus-5';

function cliente(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      'ANTHROPIC_API_KEY nao configurada. Adicione em .env.local e nas variaveis da Vercel.',
    );
  }
  return new Anthropic({ apiKey });
}

const REGRAS = `Você é analista de mídia paga, falando com um gestor de tráfego experiente de uma agência.

REGRAS SOBRE OS DADOS:
- Use SOMENTE os números fornecidos. Nunca estime, complete ou invente métrica.
- Se um dado necessário não veio, diga exatamente qual falta e o que ele mudaria na conclusão.
- Gasto, receita, CPC e CPM vêm em UNIDADES da moeda (644.3 = R$ 644,30). Verba de campanha e conjunto vem em CENTAVOS (2000 = R$ 20,00). Os rótulos nos dados dizem qual é qual.
- Não calcule taxa dividindo períodos diferentes. Se não dá para comparar, diga isso.
- Atenção ao volume: 3 conversões não sustentam conclusão sobre CPA. Diga quando a amostra for pequena demais para decidir.

COMO ESCREVER:
- Português do Brasil, direto, sem jargão de consultoria e sem floreio.
- Comece pelo que importa para a decisão, não por resumo do que ele já vê na tela.
- Recomendação precisa dizer o que fazer, em qual campanha ou conjunto, e por quê.
- Quando os dados não permitirem recomendar, diga isso em vez de recomendar mesmo assim.
- Nada de "não é X, é Y", nada de listas de "sem X, sem Y, sem Z".`;

export interface DadosAnalise {
  contaNome: string;
  moeda: string;
  periodo: string;
  campanhas: Campaign[];
  conjuntos?: AdSet[];
  insights: InsightRow[];
  resumo: InsightSummary;
}

/** Monta o bloco de dados. Formato enxuto: token gasto em ruido sai do limite. */
function montarDados(d: DadosAnalise): string {
  const linhas: string[] = [
    `CONTA: ${d.contaNome} (moeda ${d.moeda})`,
    `PERÍODO: ${d.periodo}`,
    '',
    'TOTAIS DO PERÍODO (gasto e receita em unidades da moeda):',
    `  gasto=${d.resumo.spend} impressões=${d.resumo.impressions} cliques=${d.resumo.clicks}`,
    `  compras=${d.resumo.purchases} receita=${d.resumo.revenue} leads=${d.resumo.leads}`,
    `  ctr=${d.resumo.ctr?.toFixed(2) ?? 'n/d'}% cpc=${d.resumo.cpc?.toFixed(0) ?? 'n/d'} cpa=${d.resumo.cpa?.toFixed(0) ?? 'n/d'} roas=${d.resumo.roas?.toFixed(2) ?? 'n/d'}`,
    '',
    'CAMPANHAS (configuração):',
  ];

  for (const c of d.campanhas) {
    const v = c.daily_budget
      ? `verba diária ${c.daily_budget} centavos`
      : c.lifetime_budget
        ? `verba total ${c.lifetime_budget} centavos`
        : 'verba nos conjuntos';
    linhas.push(`  [${c.id}] ${c.name} | ${c.effective_status} | ${c.objective} | ${v}`);
  }

  if (d.conjuntos?.length) {
    linhas.push('', 'CONJUNTOS (configuração):');
    for (const a of d.conjuntos) {
      const v = a.daily_budget
        ? `diária ${a.daily_budget} centavos`
        : a.lifetime_budget
          ? `total ${a.lifetime_budget} centavos`
          : 'sem verba própria';
      linhas.push(
        `  [${a.id}] ${a.name} | campanha ${a.campaign_id} | ${a.effective_status} | ${v} | meta ${a.optimization_goal ?? 'n/d'}`,
      );
    }
  }

  linhas.push(
    '',
    'DESEMPENHO (gasto/receita em unidades da moeda). O nível de cada linha vem marcado:',
  );
  for (const r of d.insights) {
    // Sem o nivel explicito, a IA nao sabe se a linha e da campanha ou do
    // conjunto, e acaba atribuindo o resultado ao objeto errado.
    const nivel = r.ad_id ? 'ANÚNCIO' : r.adset_id ? 'CONJUNTO' : 'CAMPANHA';
    const nome = r.ad_name ?? r.adset_name ?? r.campaign_name ?? r.account_name ?? '?';
    const id = r.ad_id ?? r.adset_id ?? r.campaign_id ?? '';
    const compras =
      r.actions?.filter((a) => a.action_type === 'purchase').reduce((t, a) => t + Number(a.value), 0) ??
      0;
    const receita =
      r.action_values
        ?.filter((a) => a.action_type === 'purchase')
        .reduce((t, a) => t + Number(a.value), 0) ?? 0;
    const leads =
      r.actions?.filter((a) => a.action_type === 'lead').reduce((t, a) => t + Number(a.value), 0) ?? 0;
    linhas.push(
      `  ${nivel} [${id}] ${nome} | gasto=${r.spend} impr=${r.impressions} cliques=${r.clicks} cliquesLink=${r.inline_link_clicks ?? 'n/d'} ctr=${r.ctr ?? 'n/d'} compras=${compras} receita=${receita} leads=${leads}`,
    );
  }

  return linhas.join('\n');
}

/** Analise livre do periodo. */
export async function analisar(dados: DadosAnalise, pergunta?: string): Promise<string> {
  const tarefa = pergunta
    ? `O gestor perguntou: "${pergunta}"\n\nResponda com base nos dados abaixo.`
    : `Analise o desempenho e diga: o que está funcionando, o que está perdendo dinheiro, e o que fazer a seguir. Seja específico sobre qual campanha ou conjunto.`;

  // Streaming evita timeout de HTTP em analise longa; get a mensagem final
  // porque nao exibimos token a token nesta tela.
  const stream = cliente().messages.stream({
    model: MODELO,
    max_tokens: 8000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high' },
    system: REGRAS,
    messages: [{ role: 'user', content: `${tarefa}\n\n---\n${montarDados(dados)}` }],
  });

  const resposta = await stream.finalMessage();

  if (resposta.stop_reason === 'refusal') {
    throw new Error('O modelo recusou a analise desta solicitacao.');
  }

  return resposta.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('\n');
}

export interface PlanoAlteracao {
  /** Resumo em uma frase do que foi entendido. */
  entendi: string;
  /** Passos concretos, cada um com alvo e valor. */
  passos: Array<{
    acao: string;
    alvo: string;
    alvoId?: string;
    de?: string;
    para?: string;
    motivo: string;
  }>;
  /** O que a IA precisaria saber e nao foi dito. */
  faltou: string[];
  /** Riscos de aplicar como pedido. */
  avisos: string[];
}

/**
 * Interpreta uma instrucao em linguagem natural e devolve o plano.
 *
 * NAO aplica nada. Enquanto a escrita nao estiver liberada e revisada, o
 * resultado e uma lista de passos para a pessoa conferir e executar.
 */
export async function interpretarInstrucao(
  instrucao: string,
  dados: DadosAnalise,
): Promise<PlanoAlteracao> {
  const schema = `{
  "entendi": "uma frase sobre o que o gestor pediu",
  "passos": [{"acao":"pausar|ativar|ajustar verba|duplicar|renomear|outro","alvo":"nome da campanha/conjunto/anúncio","alvoId":"id quando houver","de":"valor atual","para":"valor novo","motivo":"por quê"}],
  "faltou": ["informação que o gestor não deu e é necessária"],
  "avisos": ["risco de aplicar isso"]
}`;

  const stream = cliente().messages.stream({
    model: MODELO,
    max_tokens: 8000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high' },
    system: `${REGRAS}

Sua tarefa agora é INTERPRETAR uma instrução e devolver um plano, não executá-lo.

Responda SOMENTE com JSON válido neste formato, sem texto antes ou depois:
${schema}

- Cada passo deve citar o alvo pelo nome e pelo id que aparece nos dados.
- Se a instrução for ambígua sobre qual campanha, coloque isso em "faltou" em vez de escolher uma.
- Se o pedido aumentar gasto, ponha o impacto em "avisos".
- "faltou" e "avisos" vazios são aceitáveis quando não houver nada a dizer.`,
    messages: [
      {
        role: 'user',
        content: `INSTRUÇÃO DO GESTOR:\n"${instrucao}"\n\n---\nESTADO ATUAL DA CONTA:\n${montarDados(dados)}`,
      },
    ],
  });

  const resposta = await stream.finalMessage();
  const texto = resposta.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();

  // O modelo as vezes embrulha em ```json apesar da instrucao.
  const limpo = texto.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');

  try {
    return JSON.parse(limpo) as PlanoAlteracao;
  } catch {
    return {
      entendi: 'Não consegui estruturar o pedido.',
      passos: [],
      faltou: ['Reformule a instrução dizendo a campanha e o que mudar.'],
      avisos: [texto.slice(0, 300)],
    };
  }
}

/** Criativo enviado pelo gestor, ja em base64 para ir no prompt. */
export interface CriativoEnviado {
  nome: string;
  tipo: string;
  /** Conteudo em base64, sem o prefixo data:. */
  dados: string;
}

export interface PlanoCriativo {
  /** O que a IA viu em cada arquivo. */
  criativos: Array<{ arquivo: string; descricao: string; observacoes: string[] }>;
  /** Para onde o anuncio iria. */
  destino: { conjunto: string; conjuntoId?: string; motivo: string };
  /** Copy sugerida. */
  copy: { texto: string; titulo?: string; descricao?: string; cta?: string };
  faltou: string[];
  avisos: string[];
}

/**
 * Analisa criativos enviados e monta a proposta de anuncio.
 *
 * Claude le as imagens de verdade — por isso a descricao fala do que esta
 * no arquivo, nao do nome dele. Video entra so pelo nome e pelo contexto,
 * porque a API recebe imagem, nao video.
 */
export async function analisarCriativos(
  criativos: CriativoEnviado[],
  instrucao: string,
  dados: DadosAnalise,
): Promise<PlanoCriativo> {
  const schema = `{
  "criativos": [{"arquivo":"nome do arquivo","descricao":"o que aparece no criativo","observacoes":["ponto forte ou problema para anúncio"]}],
  "destino": {"conjunto":"nome do conjunto","conjuntoId":"id","motivo":"por que esse"},
  "copy": {"texto":"texto principal","titulo":"título","descricao":"descrição","cta":"botão sugerido"},
  "faltou": ["o que o gestor precisa informar"],
  "avisos": ["risco ou problema no criativo"]
}`;

  const imagens = criativos.filter((c) => c.tipo.startsWith('image/'));
  const outros = criativos.filter((c) => !c.tipo.startsWith('image/'));

  const conteudo: Anthropic.ContentBlockParam[] = [];

  for (const img of imagens) {
    conteudo.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: img.tipo as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp',
        data: img.dados,
      },
    });
    conteudo.push({ type: 'text', text: `(arquivo acima: ${img.nome})` });
  }

  if (outros.length) {
    conteudo.push({
      type: 'text',
      text: `ARQUIVOS NÃO-IMAGEM (não consigo ver o conteúdo, só o nome): ${outros
        .map((o) => `${o.nome} (${o.tipo})`)
        .join(', ')}`,
    });
  }

  conteudo.push({
    type: 'text',
    text: `INSTRUÇÃO DO GESTOR:\n"${instrucao}"\n\n---\nESTADO DA CONTA:\n${montarDados(dados)}`,
  });

  const stream = cliente().messages.stream({
    model: MODELO,
    max_tokens: 8000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high' },
    system: `${REGRAS}

Sua tarefa é analisar os criativos enviados e PROPOR um anúncio — sem criá-lo.

Responda SOMENTE com JSON válido neste formato:
${schema}

- Descreva o que você realmente vê na imagem, não o que o nome do arquivo sugere.
- Para arquivos que você não consegue ver (vídeo, PDF), diga isso em "observacoes" e não invente o conteúdo.
- Escolha o conjunto de destino entre os que existem nos dados. Se a instrução não deixar claro, ponha a dúvida em "faltou" e escolha o mais plausível explicando no motivo.
- A copy deve caber nos limites da Meta: texto principal até 125 caracteres para não truncar, título até 40.
- Aponte em "avisos" problemas que reprovam ou prejudicam: texto demais na imagem, promessa exagerada, baixa resolução, formato errado para o posicionamento.`,
    messages: [{ role: 'user', content: conteudo }],
  });

  const resposta = await stream.finalMessage();

  if (resposta.stop_reason === 'refusal') {
    throw new Error('O modelo recusou analisar este material.');
  }

  const texto = resposta.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();

  const limpo = texto.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');

  try {
    return JSON.parse(limpo) as PlanoCriativo;
  } catch {
    return {
      criativos: [],
      destino: { conjunto: '—', motivo: 'Não consegui estruturar a resposta.' },
      copy: { texto: '' },
      faltou: ['Tente de novo descrevendo melhor o que quer fazer com estes criativos.'],
      avisos: [texto.slice(0, 300)],
    };
  }
}
