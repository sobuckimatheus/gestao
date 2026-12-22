/**
 * GET /api/meta/accounts
 *
 * Inventario de BMs e contas de anuncio visiveis ao usuario do sistema,
 * ja com o alerta de saldo avaliado por conta.
 */

import { NextRequest, NextResponse } from 'next/server';
import { listAllAdAccounts } from '@/lib/meta/accounts';
import { evaluateAll } from '@/lib/meta/balance';
import { MetaApiError } from '@/lib/meta/client';

export const dynamic = 'force-dynamic';

/** Em producao exige CRON_SECRET; local fica liberado. Ver /api/meta/balance. */
function autorizado(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== 'production';
  return request.headers.get('authorization') === `Bearer ${secret}`;
}


export async function GET(request: NextRequest) {
  if (!autorizado(request)) {
    return NextResponse.json({ error: 'Nao autorizado.' }, { status: 401 });
  }

  try {
    const { businesses, accounts } = await listAllAdAccounts();
    const alerts = evaluateAll(accounts);

    return NextResponse.json({
      businesses,
      accounts,
      alerts,
      summary: {
        totalBusinesses: businesses.length,
        totalAccounts: accounts.length,
        needsAttention: alerts.filter((a) => a.level === 'critico' || a.level === 'aviso').length,
      },
    });
  } catch (error) {
    if (error instanceof MetaApiError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          hint: error.isAuthError
            ? 'Token invalido ou expirado. Gere um novo token do usuario do sistema.'
            : error.isRateLimit
              ? 'Limite de chamadas atingido. Aguarde alguns minutos.'
              : undefined,
        },
        { status: error.isAuthError ? 401 : 502 },
      );
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Erro desconhecido' },
      { status: 500 },
    );
  }
}
