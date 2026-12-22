/**
 * Protecao de acesso ao painel.
 *
 * O painel expoe gasto e status de contas de clientes. Publicado na Vercel,
 * ficaria aberto a qualquer pessoa com a URL — por isso o acesso passa por
 * autenticacao basica do navegador.
 *
 * Em desenvolvimento, sem PAINEL_SENHA definida, o acesso fica livre.
 */

import { NextRequest, NextResponse } from 'next/server';

export const config = {
  // Protege tudo menos os assets estaticos do Next.
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

export function middleware(request: NextRequest) {
  const senha = process.env.PAINEL_SENHA;

  // Sem senha configurada: so libera fora de producao.
  if (!senha) {
    if (process.env.NODE_ENV !== 'production') return NextResponse.next();
    return new NextResponse(
      'PAINEL_SENHA nao configurada. Defina a variavel de ambiente para liberar o acesso.',
      { status: 503 },
    );
  }

  // As rotas de API tem o proprio esquema (Bearer CRON_SECRET), para que a
  // automacao nao precise de usuario e senha.
  if (request.nextUrl.pathname.startsWith('/api/')) return NextResponse.next();

  const header = request.headers.get('authorization');

  if (header?.startsWith('Basic ')) {
    const decoded = atob(header.slice(6));
    const senhaEnviada = decoded.slice(decoded.indexOf(':') + 1);
    if (senhaEnviada === senha) return NextResponse.next();
  }

  return new NextResponse('Acesso restrito.', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Painel de Anuncios"' },
  });
}
