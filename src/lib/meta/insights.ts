/**
 * Leitura de metricas (insights) de campanhas, conjuntos e anuncios.
 *
 * UNIDADE MONETARIA — a Meta usa DUAS, e confundi-las erra o valor em 100x:
 *
 *   insights.spend, cpc, cpm, action_values -> UNIDADES (ex.: "644.3" = R$ 644,30)
 *   adaccount.amount_spent, spend_cap, balance -> CENTAVOS (ex.: "118321" = R$ 1.183,21)
 *
 * Este modulo trabalha em UNIDADES. Use formatUnits() aqui e formatCurrency()
 * (de balance.ts) para os campos da conta.
 *
 * Decisao importante: metricas de taxa (CPA, ROAS, CTR) nunca sao recalculadas
 * aqui dividindo totais de periodos diferentes. Ou vem da propria Meta, ou vem
 * de numerador e denominador da MESMA janela. Misturar janelas e a origem mais
 * comum de numero errado em painel de ads.
 */

import { graphGetAll } from './client';

export type Level = 'account' | 'campaign' | 'adset' | 'ad';

export type DatePreset =
  | 'today'
  | 'yesterday'
  | 'last_7d'
  | 'last_14d'
  | 'last_30d'
  | 'this_month'
  | 'last_month';

/** Valor de acao retornado pela Meta (compras, leads, etc). */
interface ActionValue {
  action_type: string;
  value: string;
}

export interface InsightRow {
  account_id: string;
  account_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  adset_id?: string;
  adset_name?: string;
  ad_id?: string;
  ad_name?: string;
  spend: string;
  impressions: string;
  clicks: string;
  ctr?: string;
  cpc?: string;
  cpm?: string;
  reach?: string;
  frequency?: string;
  actions?: ActionValue[];
  action_values?: ActionValue[];
  purchase_roas?: ActionValue[];
  date_start: string;
  date_stop: string;
}

const INSIGHT_FIELDS = [
  'account_id',
  'account_name',
  'campaign_id',
  'campaign_name',
  'adset_id',
  'adset_name',
  'ad_id',
  'ad_name',
  'spend',
  'impressions',
  'clicks',
  'ctr',
  'cpc',
  'cpm',
  'reach',
  'frequency',
  'actions',
  'action_values',
  'purchase_roas',
].join(',');

/**
 * Busca insights de uma conta no nivel pedido.
 *
 * Use `datePreset` OU `since`/`until`, nunca os dois: a Meta ignora um deles
 * silenciosamente e o resultado fica ambiguo.
 */
export async function getInsights(
  accountId: string,
  options: {
    level?: Level;
    datePreset?: DatePreset;
    since?: string;
    until?: string;
    token?: string;
    maxPages?: number;
  } = {},
): Promise<InsightRow[]> {
  const id = accountId.startsWith('act_') ? accountId : `act_${accountId}`;
  const level = options.level ?? 'campaign';

  const params: Record<string, string | number | undefined> = {
    fields: INSIGHT_FIELDS,
    level,
    limit: 100,
  };

  if (options.since && options.until) {
    params.time_range = JSON.stringify({ since: options.since, until: options.until });
  } else {
    params.date_preset = options.datePreset ?? 'last_7d';
  }

  return graphGetAll<InsightRow>(`${id}/insights`, {
    token: options.token,
    params,
    maxPages: options.maxPages ?? 5,
  });
}

/** Valor em unidades monetarias -> texto legivel. Nao divide por 100. */
export function formatUnits(valor: number, currency: string): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(valor);
}

/** Soma um tipo de acao (ex.: 'purchase', 'lead') de uma linha de insight. */
export function sumAction(row: InsightRow, actionType: string): number {
  const found = row.actions?.filter((a) => a.action_type === actionType) ?? [];
  return found.reduce((total, a) => total + Number(a.value || 0), 0);
}

/** Soma o valor monetario de um tipo de acao (ex.: receita de compras). */
export function sumActionValue(row: InsightRow, actionType: string): number {
  const found = row.action_values?.filter((a) => a.action_type === actionType) ?? [];
  return found.reduce((total, a) => total + Number(a.value || 0), 0);
}

export interface InsightSummary {
  /** Em UNIDADES monetarias, nao centavos. Ver nota no topo do arquivo. */
  spend: number;
  impressions: number;
  clicks: number;
  purchases: number;
  revenue: number;
  leads: number;
  /** Derivados da MESMA janela — seguro comparar. */
  ctr: number | null;
  cpc: number | null;
  cpa: number | null;
  roas: number | null;
}

/**
 * Consolida varias linhas em um resumo.
 *
 * As taxas sao calculadas no fim, sobre os totais somados do mesmo periodo,
 * e retornam null quando o denominador e zero — em vez de 0, que mentiria
 * dizendo "CPA zero" para uma campanha sem conversao.
 */
export function summarize(rows: InsightRow[]): InsightSummary {
  const spend = rows.reduce((t, r) => t + Number(r.spend || 0), 0);
  const impressions = rows.reduce((t, r) => t + Number(r.impressions || 0), 0);
  const clicks = rows.reduce((t, r) => t + Number(r.clicks || 0), 0);
  const purchases = rows.reduce((t, r) => t + sumAction(r, 'purchase'), 0);
  const leads = rows.reduce((t, r) => t + sumAction(r, 'lead'), 0);
  const revenue = rows.reduce((t, r) => t + sumActionValue(r, 'purchase'), 0);

  const conversions = purchases || leads;

  return {
    spend,
    impressions,
    clicks,
    purchases,
    revenue,
    leads,
    ctr: impressions > 0 ? (clicks / impressions) * 100 : null,
    cpc: clicks > 0 ? spend / clicks : null,
    cpa: conversions > 0 ? spend / conversions : null,
    roas: spend > 0 && revenue > 0 ? revenue / spend : null,
  };
}
