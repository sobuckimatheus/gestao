/**
 * Cliente da Meta Marketing API (Graph API v27.0).
 *
 * Camada unica de acesso a Meta. Tudo que fala com a Graph API passa por aqui,
 * para que rate limit, erros e paginacao tenham um tratamento so.
 *
 * IMPORTANTE: este modulo e SOMENTE LEITURA por design. Nenhuma funcao aqui
 * cria, edita ou pausa nada na Meta. Escrita entra em outro modulo, depois,
 * com confirmacao explicita do usuario.
 */

export const GRAPH_VERSION = 'v27.0';
export const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

/** Erro da Graph API com o contexto necessario para decidir se vale retry. */
export class MetaApiError extends Error {
  constructor(
    message: string,
    readonly code: number,
    readonly subcode: number | null,
    readonly type: string,
    readonly httpStatus: number,
    readonly traceId?: string,
  ) {
    super(message);
    this.name = 'MetaApiError';
  }

  /** Rate limit: 4 = app level, 17 = user level, 80000+ = ads-specific throttle. */
  get isRateLimit(): boolean {
    return this.code === 4 || this.code === 17 || this.code === 613 || this.code >= 80000;
  }

  /** Token invalido/expirado: exige reautenticar o usuario do sistema. */
  get isAuthError(): boolean {
    return this.code === 190 || this.code === 102;
  }

  /** Erro transitorio da Meta: vale tentar de novo. */
  get isTransient(): boolean {
    return this.code === 1 || this.code === 2 || this.httpStatus >= 500;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface RequestOptions {
  /** Token do usuario do sistema. Default: META_SYSTEM_USER_TOKEN do ambiente. */
  token?: string;
  params?: Record<string, string | number | undefined>;
  /** Tentativas totais em erro transitorio/rate limit. */
  maxRetries?: number;
}

/**
 * Faz uma chamada GET a Graph API com backoff exponencial.
 *
 * Rate limit e erro 5xx sao tentados de novo; erro de permissao ou de token
 * falha na hora, porque retry nao resolve e so queima cota.
 */
export async function graphGet<T = unknown>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const token = options.token ?? process.env.META_SYSTEM_USER_TOKEN;
  if (!token) {
    throw new Error(
      'META_SYSTEM_USER_TOKEN nao configurado. Veja docs/setup-meta.md para gerar o token do usuario do sistema.',
    );
  }

  const maxRetries = options.maxRetries ?? 3;
  const url = new URL(`${GRAPH_BASE}/${path.replace(/^\//, '')}`);

  for (const [key, value] of Object.entries(options.params ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  let lastError: MetaApiError | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      // Metricas mudam o tempo todo; cache do Next atrapalha aqui.
      cache: 'no-store',
    });

    const body = await response.json().catch(() => ({}));

    if (response.ok) return body as T;

    const err = body?.error ?? {};
    lastError = new MetaApiError(
      err.message ?? `Graph API respondeu ${response.status}`,
      err.code ?? response.status,
      err.error_subcode ?? null,
      err.type ?? 'Unknown',
      response.status,
      err.fbtrace_id,
    );

    // Erro definitivo: nao insiste.
    if (!lastError.isRateLimit && !lastError.isTransient) throw lastError;
    if (attempt === maxRetries) break;

    // Rate limit da Meta costuma pedir pausa longa; 5xx se resolve rapido.
    const baseDelay = lastError.isRateLimit ? 30_000 : 1_000;
    await sleep(baseDelay * 2 ** attempt);
  }

  throw lastError;
}

interface Paged<T> {
  data: T[];
  paging?: { next?: string; cursors?: { after?: string } };
}

/**
 * Percorre todas as paginas de um edge da Graph API.
 *
 * `maxPages` existe como trava de seguranca: sem ela, uma conta grande
 * consome a cota inteira do app em uma unica chamada.
 */
export async function graphGetAll<T = unknown>(
  path: string,
  options: RequestOptions & { maxPages?: number } = {},
): Promise<T[]> {
  const maxPages = options.maxPages ?? 10;
  const results: T[] = [];
  let after: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    const chunk = await graphGet<Paged<T>>(path, {
      ...options,
      params: { ...options.params, limit: options.params?.limit ?? 100, after },
    });

    results.push(...(chunk.data ?? []));

    after = chunk.paging?.cursors?.after;
    if (!chunk.paging?.next || !after) break;
  }

  return results;
}
