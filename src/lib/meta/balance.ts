/**
 * Monitoramento de saldo e risco de parada por pagamento.
 *
 * ATENCAO ao modelo de dados da Meta, que e contraintuitivo:
 *
 *   balance      -> valor DEVIDO a Meta (fatura em aberto), nao saldo disponivel
 *   spend_cap    -> teto total de gasto da conta; 0 significa SEM teto
 *   amount_spent -> quanto ja foi gasto contra esse teto
 *
 * Ou seja: nao existe um campo "saldo disponivel" generico. O que da para
 * medir com seguranca em qualquer conta e a folga ate o spend_cap. Saldo de
 * pre-pago exige funding_source_details, que por sua vez exige permissao
 * MANAGE na conta — algo que nem sempre temos em BM de cliente.
 *
 * Por isso cada alerta carrega a sua fonte, e a interface nunca inventa um
 * numero que a API nao deu.
 */

import { graphGet } from './client';
import type { AdAccount } from './accounts';

export type AlertLevel = 'ok' | 'info' | 'aviso' | 'critico';

export interface BalanceAlert {
  accountId: string;
  accountName: string;
  businessName?: string;
  level: AlertLevel;
  message: string;
  /** De onde saiu a conclusao — para nao confundir inferencia com dado. */
  source: 'spend_cap' | 'account_status' | 'funding_source' | 'indisponivel';
  currency: string;
  /** Folga ate o teto, em centavos. Null quando nao ha teto definido. */
  remainingCents: number | null;
  /** Percentual do teto ja consumido (0-1). Null sem teto. */
  usedRatio: number | null;
}

/** Centavos -> valor legivel na moeda da conta. */
export function formatCurrency(cents: number, currency: string): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency,
  }).format(cents / 100);
}

interface FundingSourceDetails {
  id?: string;
  type?: number;
  display_string?: string;
}

/**
 * Tenta ler a forma de pagamento da conta.
 *
 * Falha silenciosa e esperada: exige permissao MANAGE, que costuma faltar em
 * conta de cliente. Retorna null em vez de quebrar o painel inteiro.
 */
export async function tryGetFundingSource(
  accountId: string,
  token?: string,
): Promise<FundingSourceDetails | null> {
  const id = accountId.startsWith('act_') ? accountId : `act_${accountId}`;
  try {
    const res = await graphGet<{ funding_source_details?: FundingSourceDetails }>(id, {
      token,
      params: { fields: 'funding_source_details' },
      maxRetries: 0, // permissao negada nao melhora com retry
    });
    return res.funding_source_details ?? null;
  } catch {
    return null;
  }
}

/**
 * Acima deste valor, o spend_cap e sentinela da Meta, nao limite real.
 * R$ 10 milhoes: muito acima de qualquer teto que uma conta real use, e
 * abaixo do 2000000000 que a Meta grava quando nao ha limite.
 */
const TETO_SENTINELA = 1_000_000_000;

/**
 * Avalia uma conta e devolve o alerta correspondente.
 *
 * A ordem dos testes e proposital: status da conta vem primeiro porque uma
 * conta desativada ja esta parada, e nesse caso a folga de teto e irrelevante.
 */
export function evaluateAccount(
  account: AdAccount,
  options: { warnRatio?: number; criticalRatio?: number } = {},
): BalanceAlert {
  const warnRatio = options.warnRatio ?? 0.8;
  const criticalRatio = options.criticalRatio ?? 0.95;

  const base = {
    accountId: account.account_id,
    accountName: account.name,
    businessName: account.businessName,
    currency: account.currency,
  };

  // 1. Conta impedida de veicular: isso supera qualquer analise de teto.
  if (account.account_status !== 1) {
    const motivo =
      account.account_status === 3
        ? 'pagamento pendente'
        : account.account_status === 2
          ? 'conta desativada'
          : account.account_status === 7
            ? 'conta em revisao'
            : `status ${account.account_status}`;

    return {
      ...base,
      level: 'critico',
      message: `Conta nao esta veiculando: ${motivo}.`,
      source: 'account_status',
      remainingCents: null,
      usedRatio: null,
    };
  }

  const spendCap = Number(account.spend_cap ?? 0);
  const spent = Number(account.amount_spent ?? 0);

  // 2. Sem teto util.
  //
  // Alem do 0, a Meta preenche spend_cap com um valor-sentinela gigante
  // (visto: 2000000000 = R$ 20 milhoes) quando nao ha limite configurado.
  // Tratar isso como teto real faria o painel anunciar "restam R$ 19,9
  // milhoes" — verdade na API, inutil na operacao.
  if (!spendCap || spendCap >= TETO_SENTINELA) {
    return {
      ...base,
      level: 'info',
      message:
        'Sem limite de gasto definido. A Meta nao expoe saldo disponivel nesse caso — acompanhe pela forma de pagamento.',
      source: 'indisponivel',
      remainingCents: null,
      usedRatio: null,
    };
  }

  const remaining = Math.max(0, spendCap - spent);
  const ratio = spent / spendCap;

  // Conta que ATINGIU ou passou o teto.
  //
  // A Meta costuma elevar o spend_cap junto com o gasto, deixando
  // spend_cap ~= amount_spent de forma permanente. Nesse estado o 100% nao
  // significa "prestes a parar" — a conta segue veiculando (account_status
  // ja foi checado acima e esta ativa). Tratar isso como critico geraria
  // alerta constante, e alerta constante e ignorado.
  if (spent >= spendCap) {
    return {
      ...base,
      level: 'info',
      message:
        'Gasto atingiu o limite configurado, mas a conta segue ativa — a Meta costuma elevar o teto junto com o gasto. Acompanhe pela forma de pagamento.',
      source: 'spend_cap',
      remainingCents: 0,
      usedRatio: 1,
    };
  }

  if (ratio >= criticalRatio) {
    return {
      ...base,
      level: 'critico',
      message: `Restam ${formatCurrency(remaining, account.currency)} ate o limite (${Math.round(ratio * 100)}% usado). Risco de parar.`,
      source: 'spend_cap',
      remainingCents: remaining,
      usedRatio: ratio,
    };
  }

  if (ratio >= warnRatio) {
    return {
      ...base,
      level: 'aviso',
      message: `${Math.round(ratio * 100)}% do limite usado. Restam ${formatCurrency(remaining, account.currency)}.`,
      source: 'spend_cap',
      remainingCents: remaining,
      usedRatio: ratio,
    };
  }

  return {
    ...base,
    level: 'ok',
    message: `${Math.round(ratio * 100)}% do limite usado. Restam ${formatCurrency(remaining, account.currency)}.`,
    source: 'spend_cap',
    remainingCents: remaining,
    usedRatio: ratio,
  };
}

const LEVEL_ORDER: Record<AlertLevel, number> = { critico: 0, aviso: 1, info: 2, ok: 3 };

/**
 * Limites de alerta vindos do ambiente, com validacao.
 *
 * Valor fora de (0, 1] cai no padrao, para que um .env errado nao desligue
 * o alerta silenciosamente.
 */
export function ratiosFromEnv(): { warnRatio: number; criticalRatio: number } {
  const parse = (raw: string | undefined, fallback: number) => {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 && n <= 1 ? n : fallback;
  };
  return {
    warnRatio: parse(process.env.META_WARN_RATIO, 0.8),
    criticalRatio: parse(process.env.META_CRITICAL_RATIO, 0.95),
  };
}

/** Avalia varias contas e ordena pelo que precisa de atencao primeiro. */
export function evaluateAll(
  accounts: AdAccount[],
  options?: { warnRatio?: number; criticalRatio?: number },
): BalanceAlert[] {
  return accounts
    .map((a) => evaluateAccount(a, options))
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}
