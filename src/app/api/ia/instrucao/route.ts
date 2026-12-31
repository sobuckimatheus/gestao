/**
 * POST /api/ia/instrucao
 *
 * Interpreta uma instrucao em linguagem natural e devolve o PLANO da
 * alteracao. NAO aplica nada na Meta — `aplicado: false` sai sempre na
 * resposta para que nenhum consumidor confunda proposta com execucao.
 *
 * body: { account, instrucao, preset? }
 */

import { NextRequest, NextResponse } from 'next/server';
import { getInsights, summarize, type DatePreset } from '@/lib/meta/insights';
import { listCampaigns, listAdSets } from '@/lib/meta/structure';
import { getAdAccount } from '@/lib/meta/accounts';
import { interpretarInstrucao } from '@/lib/ia/analise';
import { MetaApiError } from '@/lib/meta/client';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function autorizado(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== 'production';
  return request.headers.get('authorization') === `Bearer ${secret}`;
}

export async function POST(request: NextRequest) {
  if (!autorizado(request)) {
    return NextResponse.json({ error: 'Nao autorizado.' }, { status: 401 });
  }

  let body: { account?: string; instrucao?: string; preset?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Corpo invalido.' }, { status: 400 });
  }

  if (!body.account || !body.instrucao) {
    return NextResponse.json(
      { error: 'Campos "account" e "instrucao" sao obrigatorios.' },
      { status: 400 },
    );
  }

  const preset = (body.preset ?? 'last_7d') as DatePreset;

  try {
    const [conta, campanhas, conjuntos, insCamp, insAdset, insAd] = await Promise.all([
      getAdAccount(body.account),
      listCampaigns(body.account),
      listAdSets(body.account, { deConta: true }),
      getInsights(body.account, { level: 'campaign', datePreset: preset }),
      getInsights(body.account, { level: 'adset', datePreset: preset }),
      getInsights(body.account, { level: 'ad', datePreset: preset }),
    ]);

    const plano = await interpretarInstrucao(body.instrucao, {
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
