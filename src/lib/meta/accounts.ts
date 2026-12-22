/**
 * Descoberta de BMs e contas de anuncio.
 *
 * O caso aqui e uma BM principal (agencia) com varias BMs de clientes
 * compartilhadas. A Meta expoe isso por edges diferentes, e a diferenca
 * importa:
 *
 *   /{bm}/owned_ad_accounts   -> contas que a BM e dona
 *   /{bm}/client_ad_accounts  -> contas de clientes compartilhadas com a BM
 *
 * O segundo e o que lista as contas das BMs de cliente. Ler so o primeiro
 * faz o painel aparecer vazio, que e o erro classico nesse setup.
 */

import { graphGet, graphGetAll } from './client';

/** account_status da Meta. 1 = ativa; o resto impede veicular. */
export const ACCOUNT_STATUS: Record<number, string> = {
  1: 'Ativa',
  2: 'Desativada',
  3: 'Pagamento pendente',
  7: 'Em revisao',
  9: 'Periodo de graca',
  100: 'Fechada',
  101: 'Qualquer ativa',
  201: 'Qualquer fechada',
};

export interface BusinessManager {
  id: string;
  name: string;
  /** Presente quando a BM e verificada; util para saber o que da pra confiar. */
  verification_status?: string;
}

export interface AdAccount {
  id: string;
  /** act_XXXXX — e esse o formato aceito nas chamadas de insights. */
  account_id: string;
  name: string;
  account_status: number;
  currency: string;
  timezone_name: string;
  /** Valor DEVIDO a Meta, em centavos. Nao e saldo disponivel. */
  balance: string;
  /** Limite de gasto da conta, em centavos. Null quando nao ha limite. */
  spend_cap: string | null;
  amount_spent: string;
  /** Qual BM entregou essa conta — a principal ou uma BM de cliente. */
  businessId?: string;
  businessName?: string;
}

const AD_ACCOUNT_FIELDS = [
  'id',
  'account_id',
  'name',
  'account_status',
  'currency',
  'timezone_name',
  'balance',
  'spend_cap',
  'amount_spent',
].join(',');

/**
 * Lista as BMs que o token enxerga.
 *
 * ATENCAO: `/me/businesses` lista as BMs onde o usuario foi adicionado como
 * MEMBRO. Um usuario do sistema PERTENCE a sua BM em vez de ser membro dela,
 * entao esse edge volta VAZIO para ele — mesmo com business_management e com
 * as contas todas acessiveis.
 *
 * Por isso a descoberta e em camadas:
 *   1. /me/businesses                 -> funciona para token de pessoa
 *   2. META_BUSINESS_ID do ambiente   -> caminho do usuario do sistema
 *
 * Sem isso o painel aparece vazio com um token perfeitamente valido.
 */
export async function listBusinesses(token?: string): Promise<BusinessManager[]> {
  const found = new Map<string, BusinessManager>();

  try {
    const fromMe = await graphGetAll<BusinessManager>('me/businesses', {
      token,
      params: { fields: 'id,name,verification_status' },
    });
    for (const b of fromMe) found.set(b.id, b);
  } catch {
    // Token de usuario do sistema costuma negar este edge: segue para o fallback.
  }

  // Fallback: a BM configurada no ambiente, buscada pelo ID.
  const configured = process.env.META_BUSINESS_ID;
  if (configured && !found.has(configured)) {
    try {
      const bm = await graphGet<BusinessManager>(configured, {
        token,
        params: { fields: 'id,name,verification_status' },
      });
      found.set(bm.id, bm);
    } catch {
      // ID errado ou sem acesso: o painel mostra o estado vazio com instrucao.
    }
  }

  return [...found.values()];
}

/**
 * Lista as contas de uma BM, juntando as proprias e as de clientes.
 *
 * Uma BM de cliente pode negar um dos dois edges conforme o nivel de acesso
 * concedido. Por isso cada edge e tolerado isoladamente: perder um nao pode
 * derrubar a leitura do outro.
 */
export async function listAdAccountsForBusiness(
  businessId: string,
  businessName: string,
  token?: string,
): Promise<AdAccount[]> {
  const edges = ['owned_ad_accounts', 'client_ad_accounts'] as const;
  const accounts: AdAccount[] = [];

  for (const edge of edges) {
    try {
      const batch = await graphGetAll<AdAccount>(`${businessId}/${edge}`, {
        token,
        params: { fields: AD_ACCOUNT_FIELDS },
      });
      accounts.push(...batch.map((a) => ({ ...a, businessId, businessName })));
    } catch {
      // Sem acesso a este edge nesta BM: segue para o proximo.
      continue;
    }
  }

  // A mesma conta pode vir pelos dois edges.
  return [...new Map(accounts.map((a) => [a.id, a])).values()];
}

/**
 * Inventario completo: todas as BMs e todas as contas visiveis.
 *
 * E o que alimenta a tela inicial do painel.
 */
export async function listAllAdAccounts(token?: string): Promise<{
  businesses: BusinessManager[];
  accounts: AdAccount[];
}> {
  const businesses = await listBusinesses(token);

  const batches = await Promise.all(
    businesses.map((b) => listAdAccountsForBusiness(b.id, b.name, token)),
  );

  return { businesses, accounts: batches.flat() };
}

/** Busca uma conta especifica. `accountId` com ou sem o prefixo act_. */
export async function getAdAccount(accountId: string, token?: string): Promise<AdAccount> {
  const id = accountId.startsWith('act_') ? accountId : `act_${accountId}`;
  return graphGet<AdAccount>(id, { token, params: { fields: AD_ACCOUNT_FIELDS } });
}
