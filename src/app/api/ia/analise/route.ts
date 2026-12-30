/**
 * POST /api/ia/analise
 *
 * Analisa uma conta com Claude. Os dados vem prontos da Meta: a IA nao
 * chama a Meta, so interpreta o que recebeu.
 *
 * body: { account, preset?, pergunta?, nivel? }
 */

import { NextRequest, NextResponse } from 'next/server';
import { getInsights, summarize, type DatePreset, type Level } from '@/lib/meta/insights';
import { listCampaigns, listAdSets } from '@/lib/meta/structure';
import { getAdAccount } from '@/lib/meta/accounts';
import { analisar } from '@/lib/ia/analise';
import { MetaApiError } from '@/lib/meta/client';

export const dynamic = 'force-dynamic';
// Analise com effort alto passa dos 60s padrao da Vercel.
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

  let body: { account?: string; preset?: string; pergunta?: string; nivel?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Corpo invalido.' }, { status: 400 });
  }

  if (!body.account) {
    return NextResponse.json({ error: 'Campo "account" e obrigatorio.' }, { status: 400 });
  }

  const preset = (body.preset ?? 'last_7d') as DatePreset;
  const nivel = (body.nivel ?? 'campaign') as Level;

  try {
    const [conta, campanhas, conjuntos, insights] = await Promise.all([
      getAdAccount(body.account),
      listCampaigns(body.account),
      listAdSets(body.account, { deConta: true }),
      getInsights(body.account, { level: nivel, datePreset: preset }),
    ]);

    const texto = await analisar(
      {
        contaNome: conta.name,
        moeda: conta.currency,
        periodo: preset,
        campanhas,
        conjuntos,
        insights,
        resumo: summarize(insights),
      },
      body.pergunta,
    );

    return NextResponse.json({ analise: texto, periodo: preset, conta: conta.name });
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
