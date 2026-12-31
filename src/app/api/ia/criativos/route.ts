/**
 * POST /api/ia/criativos  (multipart/form-data)
 *
 * Recebe os arquivos de criativo e devolve a proposta de anuncio: o que a IA
 * viu em cada arquivo, conjunto de destino, copy e avisos.
 *
 * NAO envia nada para a Meta. Subir criativo exige ads_management com Acesso
 * Avancado, que ainda nao temos — `aplicado: false` sai sempre na resposta.
 *
 * campos: account, instrucao, preset?, arquivos[]
 */

import { NextRequest, NextResponse } from 'next/server';
import { getInsights, summarize, type DatePreset } from '@/lib/meta/insights';
import { listCampaigns, listAdSets } from '@/lib/meta/structure';
import { getAdAccount } from '@/lib/meta/accounts';
import { analisarCriativos, type CriativoEnviado } from '@/lib/ia/analise';
import { MetaApiError } from '@/lib/meta/client';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Limite por arquivo. A API da Anthropic recusa requisicao acima de ~32MB. */
const MAX_ARQUIVO = 5 * 1024 * 1024;
const MAX_ARQUIVOS = 6;

const TIPOS_OK = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/quicktime',
];

function autorizado(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== 'production';
  return request.headers.get('authorization') === `Bearer ${secret}`;
}

export async function POST(request: NextRequest) {
  if (!autorizado(request)) {
    return NextResponse.json({ error: 'Nao autorizado.' }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Envio invalido.' }, { status: 400 });
  }

  const account = String(form.get('account') ?? '');
  const instrucao = String(form.get('instrucao') ?? '');
  const preset = (String(form.get('preset') ?? 'last_7d') || 'last_7d') as DatePreset;

  if (!account || !instrucao) {
    return NextResponse.json(
      { error: 'Campos "account" e "instrucao" sao obrigatorios.' },
      { status: 400 },
    );
  }

  const enviados = form.getAll('arquivos').filter((a): a is File => a instanceof File);

  if (enviados.length === 0) {
    return NextResponse.json({ error: 'Nenhum arquivo enviado.' }, { status: 400 });
  }
  if (enviados.length > MAX_ARQUIVOS) {
    return NextResponse.json(
      { error: `No maximo ${MAX_ARQUIVOS} arquivos por vez.` },
      { status: 400 },
    );
  }

  const criativos: CriativoEnviado[] = [];
  for (const arquivo of enviados) {
    if (!TIPOS_OK.includes(arquivo.type)) {
      return NextResponse.json(
        { error: `Tipo nao aceito em "${arquivo.name}": ${arquivo.type || 'desconhecido'}.` },
        { status: 400 },
      );
    }
    if (arquivo.size > MAX_ARQUIVO) {
      return NextResponse.json(
        { error: `"${arquivo.name}" passa de 5 MB.` },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await arquivo.arrayBuffer());
    criativos.push({
      nome: arquivo.name,
      tipo: arquivo.type,
      dados: buffer.toString('base64'),
    });
  }

  try {
    const [conta, campanhas, conjuntos, insCamp, insAdset, insAd] = await Promise.all([
      getAdAccount(account),
      listCampaigns(account),
      listAdSets(account, { deConta: true }),
      getInsights(account, { level: 'campaign', datePreset: preset }),
      getInsights(account, { level: 'adset', datePreset: preset }),
      getInsights(account, { level: 'ad', datePreset: preset }),
    ]);

    const plano = await analisarCriativos(criativos, instrucao, {
      contaNome: conta.name,
      moeda: conta.currency,
      periodo: preset,
      campanhas,
      conjuntos,
      insights: [...insCamp, ...insAdset, ...insAd],
      resumo: summarize(insCamp),
    });

    return NextResponse.json({ plano, aplicado: false, conta: conta.name });
  } catch (error) {
    if (error instanceof MetaApiError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 502 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Erro desconhecido' },
      { status: 500 },
    );
  }
}
