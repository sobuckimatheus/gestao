/**
 * Controle de acesso ao painel.
 *
 * O painel expoe gasto e status de contas de clientes; publicado, ficaria
 * aberto a qualquer um com a URL. Quem nao tem sessao valida vai para /login.
 *
 * As rotas /api/* ficam de fora: elas usam Bearer CRON_SECRET, para que a
 * automacao nao precise de sessao de navegador.
 */

import { NextRequest, NextResponse } from 'next/server';
import { COOKIE_SESSAO, sessaoValida } from '@/lib/auth';

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // API tem o proprio esquema de autenticacao (Bearer), e /api/login
  // precisa ser alcancavel justamente por quem ainda nao tem sessao.
  if (pathname.startsWith('/api/')) return NextResponse.next();

  const senha = process.env.PAINEL_SENHA;

  // Sem senha configurada: livre em desenvolvimento, bloqueado em producao.
  if (!senha) {
    if (process.env.NODE_ENV !== 'production') return NextResponse.next();
    return new NextResponse(
      'PAINEL_SENHA nao configurada. Defina a variavel de ambiente para liberar o acesso.',
      { status: 503 },
    );
  }

  const logado = await sessaoValida(request.cookies.get(COOKIE_SESSAO)?.value, senha);

  if (pathname === '/login') {
    // Ja logado abrindo /login: manda para o painel.
    if (logado) return NextResponse.redirect(new URL('/', request.url));
    return NextResponse.next();
  }

  if (logado) return NextResponse.next();

  // Guarda o destino para voltar a ele depois do login.
  const url = new URL('/login', request.url);
  if (pathname !== '/') url.searchParams.set('de', pathname);
  return NextResponse.redirect(url);
}
