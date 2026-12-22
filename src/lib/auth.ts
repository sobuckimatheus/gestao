/**
 * Sessao do painel.
 *
 * O cookie de sessao e ASSINADO com HMAC-SHA256. Sem assinatura, qualquer
 * pessoa poderia escrever o cookie na mao e entrar — um cookie "logado=1" nao
 * protege nada.
 *
 * Usa Web Crypto (nao o modulo `crypto` do Node) porque o middleware roda no
 * runtime Edge da Vercel, onde o modulo nativo nao existe.
 */

export const COOKIE_SESSAO = 'painel_sessao';

/** Duracao da sessao: 7 dias. */
const DURACAO_MS = 7 * 24 * 60 * 60 * 1000;

const encoder = new TextEncoder();

function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return btoa(String.fromCharCode(...arr))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function assinar(dados: string, segredo: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(segredo),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return base64url(await crypto.subtle.sign('HMAC', key, encoder.encode(dados)));
}

/**
 * Comparacao em tempo constante.
 *
 * Comparar com === vaza informacao pelo tempo de resposta, permitindo
 * descobrir a assinatura caractere a caractere.
 */
function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Cria o valor do cookie: `<expiracao>.<assinatura>`. */
export async function criarSessao(segredo: string): Promise<string> {
  const expiraEm = String(Date.now() + DURACAO_MS);
  return `${expiraEm}.${await assinar(expiraEm, segredo)}`;
}

/** Confere assinatura e validade. Qualquer problema invalida a sessao. */
export async function sessaoValida(valor: string | undefined, segredo: string): Promise<boolean> {
  if (!valor) return false;

  const corte = valor.lastIndexOf('.');
  if (corte <= 0) return false;

  const expiraEm = valor.slice(0, corte);
  const assinatura = valor.slice(corte + 1);

  const prazo = Number(expiraEm);
  if (!Number.isFinite(prazo) || Date.now() > prazo) return false;

  return iguais(assinatura, await assinar(expiraEm, segredo));
}

/** Opcoes do cookie. httpOnly impede leitura por JavaScript. */
export function opcoesCookie(producao: boolean) {
  return {
    httpOnly: true,
    secure: producao,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: DURACAO_MS / 1000,
  };
}
