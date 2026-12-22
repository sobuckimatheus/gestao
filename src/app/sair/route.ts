/**
 * GET /sair — encerra a sessao e volta para o login.
 *
 * Apaga o cookie assinado; sem ele o middleware redireciona para /login.
 */

import { NextRequest, NextResponse } from 'next/server';
import { COOKIE_SESSAO } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const response = NextResponse.redirect(new URL('/login', request.url));
  response.cookies.set(COOKIE_SESSAO, '', { path: '/', maxAge: 0 });
  return response;
}
