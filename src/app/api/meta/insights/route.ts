/**
 * GET /api/meta/insights?account=123&level=campaign&preset=last_7d
 *
 * Metricas de uma conta, no nivel pedido, com resumo consolidado.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getInsights, summarize, type Level, type DatePreset } from '@/lib/meta/insights';
import { MetaApiError } from '@/lib/meta/client';

export const dynamic = 'force-dynamic';

/** Em producao exige CRON_SECRET; local fica liberado. Ver /api/meta/balance. */
function autorizado(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== 'production';
  return request.headers.get('authorization') === `Bearer ${secret}`;
}


const VALID_LEVELS: Level[] = ['account', 'campaign', 'adset', 'ad'];
const VALID_PRESETS: DatePreset[] = [
  'today',
  'yesterday',
  'last_7d',
  'last_14d',
  'last_30d',
  'this_month',
  'last_month',
];

export async function GET(request: NextRequest) {
  if (!autorizado(request)) {
    return NextResponse.json({ error: 'Nao autorizado.' }, { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  const account = params.get('account');

  if (!account) {
    return NextResponse.json({ error: 'Parametro "account" e obrigatorio.' }, { status: 400 });
  }

  const level = (params.get('level') ?? 'campaign') as Level;
  if (!VALID_LEVELS.includes(level)) {
    return NextResponse.json(
      { error: `Nivel invalido. Use: ${VALID_LEVELS.join(', ')}.` },
      { status: 400 },
    );
  }

  const preset = (params.get('preset') ?? 'last_7d') as DatePreset;
  if (!VALID_PRESETS.includes(preset)) {
    return NextResponse.json(
      { error: `Periodo invalido. Use: ${VALID_PRESETS.join(', ')}.` },
      { status: 400 },
    );
  }

  try {
    const rows = await getInsights(account, { level, datePreset: preset });

    return NextResponse.json({
      account,
      level,
      preset,
      rows,
      summary: summarize(rows),
    });
  } catch (error) {
    if (error instanceof MetaApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.isAuthError ? 401 : 502 },
      );
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Erro desconhecido' },
      { status: 500 },
    );
  }
}
