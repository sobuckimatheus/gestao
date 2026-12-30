/**
 * GET /api/meta/structure?account=X&ativos=1&nivel=tudo
 *
 * Campanhas, conjuntos e anuncios de uma conta.
 */

import { NextRequest, NextResponse } from 'next/server';
import { listCampaigns, listAdSets, listAds } from '@/lib/meta/structure';
import { MetaApiError } from '@/lib/meta/client';

export const dynamic = 'force-dynamic';

function autorizado(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== 'production';
  return request.headers.get('authorization') === `Bearer ${secret}`;
}

export async function GET(request: NextRequest) {
  if (!autorizado(request)) {
    return NextResponse.json({ error: 'Nao autorizado.' }, { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  const account = params.get('account');
  if (!account) {
    return NextResponse.json({ error: 'Parametro "account" e obrigatorio.' }, { status: 400 });
  }

  const apenasAtivos = params.get('ativos') === '1';
  const nivel = params.get('nivel') ?? 'tudo';

  try {
    // Em paralelo: chamadas independentes; serializar triplicaria a espera.
    const [campanhas, conjuntos, anuncios] = await Promise.all([
      listCampaigns(account, { apenasAtivos }),
      nivel === 'campanhas'
        ? Promise.resolve([])
        : listAdSets(account, { apenasAtivos, deConta: true }),
      nivel === 'tudo' ? listAds(account, { apenasAtivos, deConta: true }) : Promise.resolve([]),
    ]);

    return NextResponse.json({ account, campanhas, conjuntos, anuncios });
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
