/**
 * GET /api/meta/balance?only=risco
 *
 * Endpoint de alertas, pensado para automacao (n8n, cron, WhatsApp/Telegram).
 *
 * Diferente de /api/meta/accounts, a resposta aqui e enxuta e ja vem pronta
 * para virar mensagem: so o que precisa de atencao, com um texto montado.
 */

import { NextRequest, NextResponse } from 'next/server';
import { listAllAdAccounts } from '@/lib/meta/accounts';
import { evaluateAll, ratiosFromEnv, type AlertLevel } from '@/lib/meta/balance';
import { MetaApiError } from '@/lib/meta/client';

export const dynamic = 'force-dynamic';

/**
 * Protege a rota quando publicada.
 *
 * Esta resposta carrega dados financeiros de contas de clientes, entao em
 * producao ela NAO pode ficar aberta. Com CRON_SECRET definido, exige
 * `Authorization: Bearer <segredo>` — formato que o Cron da Vercel ja envia.
 *
 * Sem CRON_SECRET, so libera fora de producao (desenvolvimento local).
 */
function autorizado(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== 'production';
  return request.headers.get('authorization') === `Bearer ${secret}`;
}

export async function GET(request: NextRequest) {
  if (!autorizado(request)) {
    return NextResponse.json(
      {
        error: 'Nao autorizado.',
        hint: 'Defina CRON_SECRET nas variaveis de ambiente e envie Authorization: Bearer <segredo>.',
      },
      { status: 401 },
    );
  }

  const onlyRisk = request.nextUrl.searchParams.get('only') === 'risco';

  try {
    const { accounts } = await listAllAdAccounts();
    const all = evaluateAll(accounts, ratiosFromEnv());

    const atencao: AlertLevel[] = ['critico', 'aviso'];
    const alerts = onlyRisk ? all.filter((a) => atencao.includes(a.level)) : all;

    // Texto pronto para mensagem. Vazio quando nao ha nada a avisar, para que
    // a automacao possa simplesmente nao enviar nada.
    const riscos = all.filter((a) => atencao.includes(a.level));
    const mensagem = riscos.length
      ? [
          `${riscos.length} conta(s) precisam de atencao:`,
          ...riscos.map(
            (a) =>
              `- ${a.accountName}${a.businessName ? ` (${a.businessName})` : ''}: ${a.message}`,
          ),
        ].join('\n')
      : '';

    return NextResponse.json({
      checkedAt: new Date().toISOString(),
      total: accounts.length,
      counts: {
        critico: all.filter((a) => a.level === 'critico').length,
        aviso: all.filter((a) => a.level === 'aviso').length,
        info: all.filter((a) => a.level === 'info').length,
        ok: all.filter((a) => a.level === 'ok').length,
      },
      /** true quando ha algo a comunicar — gatilho natural para a automacao. */
      needsAttention: riscos.length > 0,
      mensagem,
      alerts,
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
