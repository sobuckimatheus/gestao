/**
 * Estrutura da conta: campanhas -> conjuntos -> anuncios.
 *
 * Separado de insights.ts porque sao coisas diferentes: aqui esta a
 * CONFIGURACAO (status, verba, segmentacao, criativo) e la estao os
 * RESULTADOS. A analise da IA precisa dos dois, mas as telas nem sempre.
 *
 * SOMENTE LEITURA, como todo o resto do projeto por enquanto.
 */

import { graphGetAll } from './client';

/**
 * `status` e o que foi configurado; `effective_status` e o que a Meta esta
 * realmente fazendo. Uma campanha ACTIVE dentro de uma conta sem saldo tem
 * effective_status diferente — e e esse que explica por que nao roda.
 */
export interface Campaign {
  id: string;
  name: string;
  status: string;
  effective_status: string;
  objective: string;
  daily_budget?: string;
  lifetime_budget?: string;
  budget_remaining?: string;
  start_time?: string;
  stop_time?: string;
  created_time?: string;
}

export interface AdSet {
  id: string;
  name: string;
  status: string;
  effective_status: string;
  campaign_id: string;
  daily_budget?: string;
  lifetime_budget?: string;
  budget_remaining?: string;
  optimization_goal?: string;
  billing_event?: string;
  bid_strategy?: string;
  bid_amount?: string;
  targeting?: Record<string, unknown>;
  start_time?: string;
  end_time?: string;
}

export interface Ad {
  id: string;
  name: string;
  status: string;
  effective_status: string;
  adset_id: string;
  campaign_id: string;
  creative?: {
    id: string;
    name?: string;
    /**
     * Miniatura do criativo.
     *
     * CUIDADO: para video sem capa definida a Meta devolve a MESMA imagem de
     * fallback (muitas vezes a logo da pagina) em criativos diferentes. Para
     * a capa real do video, use object_story_spec.video_data.image_url, que
     * varia por criativo. Ver miniatura().
     */
    thumbnail_url?: string;
    /** So em criativo de imagem; video traz video_id. */
    image_url?: string;
    video_id?: string;
    object_type?: string;
    body?: string;
    title?: string;
    object_story_spec?: {
      video_data?: { video_id?: string; image_url?: string; image_hash?: string };
      link_data?: { picture?: string; image_hash?: string };
    };
  };
  created_time?: string;
}

const CAMPAIGN_FIELDS = [
  'id',
  'name',
  'status',
  'effective_status',
  'objective',
  'daily_budget',
  'lifetime_budget',
  'budget_remaining',
  'start_time',
  'stop_time',
  'created_time',
].join(',');

const ADSET_FIELDS = [
  'id',
  'name',
  'status',
  'effective_status',
  'campaign_id',
  'daily_budget',
  'lifetime_budget',
  'budget_remaining',
  'optimization_goal',
  'billing_event',
  'bid_strategy',
  'bid_amount',
  'targeting',
  'start_time',
  'end_time',
].join(',');

const AD_FIELDS = [
  'id',
  'name',
  'status',
  'effective_status',
  'adset_id',
  'campaign_id',
  'creative{id,name,thumbnail_url,image_url,video_id,object_type,body,title,object_story_spec}',
  'created_time',
].join(',');

function actId(accountId: string): string {
  return accountId.startsWith('act_') ? accountId : `act_${accountId}`;
}

/**
 * Filtro de status da Meta.
 *
 * Sem filtro, a conta devolve tambem campanhas arquivadas e excluidas, que
 * poluem a tela e gastam cota de leitura a toa.
 */
function filtroStatus(apenasAtivos: boolean): Record<string, string> {
  return apenasAtivos
    ? { effective_status: JSON.stringify(['ACTIVE']) }
    : { effective_status: JSON.stringify(['ACTIVE', 'PAUSED']) };
}

export async function listCampaigns(
  accountId: string,
  options: { apenasAtivos?: boolean; token?: string } = {},
): Promise<Campaign[]> {
  return graphGetAll<Campaign>(`${actId(accountId)}/campaigns`, {
    token: options.token,
    params: { fields: CAMPAIGN_FIELDS, ...filtroStatus(options.apenasAtivos ?? false) },
    maxPages: 3,
  });
}

export async function listAdSets(
  parentId: string,
  options: { apenasAtivos?: boolean; token?: string; deConta?: boolean } = {},
): Promise<AdSet[]> {
  const path = options.deConta ? `${actId(parentId)}/adsets` : `${parentId}/adsets`;
  return graphGetAll<AdSet>(path, {
    token: options.token,
    params: { fields: ADSET_FIELDS, ...filtroStatus(options.apenasAtivos ?? false) },
    maxPages: 3,
  });
}

export async function listAds(
  parentId: string,
  options: { apenasAtivos?: boolean; token?: string; deConta?: boolean } = {},
): Promise<Ad[]> {
  const path = options.deConta ? `${actId(parentId)}/ads` : `${parentId}/ads`;
  return graphGetAll<Ad>(path, {
    token: options.token,
    params: { fields: AD_FIELDS, ...filtroStatus(options.apenasAtivos ?? false) },
    maxPages: 3,
  });
}

/**
 * Miniatura do anuncio, na melhor fonte disponivel.
 *
 * A ordem importa. `thumbnail_url` parece o campo certo, mas em video sem
 * capa definida a Meta repete a mesma imagem de fallback para criativos
 * diferentes — o painel entao mostra a logo da pagina em todos os anuncios.
 * A capa real vem do object_story_spec, que varia por criativo.
 */
export function miniatura(ad: Ad): string | null {
  const c = ad.creative;
  if (!c) return null;

  const story = c.object_story_spec;
  const url =
    story?.video_data?.image_url ??
    story?.link_data?.picture ??
    c.image_url ??
    c.thumbnail_url ??
    null;

  if (!url) return null;

  // Tudo passa pelo proxy, por dois motivos:
  //   - facebook.com/ads/image responde 302 para o CDN, e o navegador nao
  //     segue esse redirect cross-origin;
  //   - as URLs de CDN vem com assinatura que expira, e a imagem some da tela
  //     sem erro visivel.
  return `/api/meta/thumb?src=${encodeURIComponent(url)}`;
}

/** Verba em centavos: diaria, ou vitalicia quando nao ha diaria. */
export function verba(obj: Campaign | AdSet): { valor: number; tipo: 'diaria' | 'total' } | null {
  const diaria = Number(obj.daily_budget ?? 0);
  if (diaria > 0) return { valor: diaria, tipo: 'diaria' };

  const total = Number(obj.lifetime_budget ?? 0);
  if (total > 0) return { valor: total, tipo: 'total' };

  // Campanha com CBO desligado tem a verba nos conjuntos, nao nela.
  return null;
}

/**
 * Traducao dos effective_status que mais aparecem.
 *
 * Mostrar "CAMPAIGN_PAUSED" cru obriga o operador a decorar codigo da Meta
 * para entender por que o anuncio nao roda.
 */
export const STATUS_PT: Record<string, string> = {
  ACTIVE: 'Ativo',
  PAUSED: 'Pausado',
  DELETED: 'Excluído',
  ARCHIVED: 'Arquivado',
  CAMPAIGN_PAUSED: 'Campanha pausada',
  ADSET_PAUSED: 'Conjunto pausado',
  DISAPPROVED: 'Reprovado',
  PENDING_REVIEW: 'Em análise',
  IN_PROCESS: 'Processando',
  WITH_ISSUES: 'Com problemas',
  PREAPPROVED: 'Pré-aprovado',
  PENDING_BILLING_INFO: 'Falta forma de pagamento',
};

export function statusPt(status: string): string {
  return STATUS_PT[status] ?? status;
}

/** Objetivos de campanha, na nomenclatura atual (Outcome-Driven). */
export const OBJETIVO_PT: Record<string, string> = {
  OUTCOME_TRAFFIC: 'Tráfego',
  OUTCOME_ENGAGEMENT: 'Engajamento',
  OUTCOME_LEADS: 'Leads',
  OUTCOME_SALES: 'Vendas',
  OUTCOME_AWARENESS: 'Reconhecimento',
  OUTCOME_APP_PROMOTION: 'Promoção de app',
};

export function objetivoPt(objetivo: string): string {
  return OBJETIVO_PT[objetivo] ?? objetivo;
}
