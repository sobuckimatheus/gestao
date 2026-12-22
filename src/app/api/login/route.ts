/**
 * POST /api/login — valida a senha e cria a sessao.
 *
 * Route Handler em vez de Server Action: o formulario e HTML puro, o
 * navegador segue o redirect sozinho e o login funciona mesmo sem
 * JavaScript. Server Action responde 303 processado pelo cliente, o que
 * complicava o fluxo com middleware sem ganho nenhum aqui.
 */

import { NextRequest, NextResponse } from 'next/server';
import { COOKIE_SESSAO, criarSessao, opcoesCookie } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const senha = process.env.PAINEL_SENHA;
  const form = await request.formData();
  const enviada = String(form.get('senha') ?? '');
  const destinoBruto = String(form.get('de') ?? '/');

  if (!senha) {
    return NextResponse.redirect(new URL('/login?erro=config', request.url), 303);
  }

  if (enviada !== senha) {
    return NextResponse.redirect(new URL('/login?erro=1', request.url), 303);
  }

  // So aceita caminho interno: evita redirecionar para site externo.
  const destino =
    destinoBruto.startsWith('/') && !destinoBruto.startsWith('//') ? destinoBruto : '/';

  const response = NextResponse.redirect(new URL(destino, request.url), 303);
  response.cookies.set(
    COOKIE_SESSAO,
    await criarSessao(senha),
    opcoesCookie(process.env.NODE_ENV === 'production'),
  );
  return response;
}
