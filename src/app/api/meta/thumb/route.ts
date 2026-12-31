/**
 * GET /api/meta/thumb?src=<url>
 *
 * Serve a miniatura do criativo passando pelo servidor.
 *
 * Por que isto existe: a capa real do video vem em
 * object_story_spec.video_data.image_url, que e uma URL do facebook.com/ads/image
 * respondendo 302 para o CDN. O navegador nao segue esse redirect a partir de
 * outra origem, e a imagem quebra. Aqui o redirect e resolvido no servidor.
 *
 * So aceita hosts da Meta: sem essa trava, a rota viraria um proxy aberto
 * para qualquer URL da internet.
 */

import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const HOSTS_OK = /(^|\.)(facebook\.com|fbcdn\.net|akamaihd\.net)$/i;

export async function GET(request: NextRequest) {
  const src = request.nextUrl.searchParams.get('src');
  if (!src) {
    return NextResponse.json({ error: 'Parametro "src" e obrigatorio.' }, { status: 400 });
  }

  let alvo: URL;
  try {
    alvo = new URL(src);
  } catch {
    return NextResponse.json({ error: 'URL invalida.' }, { status: 400 });
  }

  if (alvo.protocol !== 'https:' || !HOSTS_OK.test(alvo.hostname)) {
    return NextResponse.json({ error: 'Origem nao permitida.' }, { status: 403 });
  }

  try {
    // redirect: 'follow' e o ponto: resolve o 302 que o navegador nao segue.
    const resposta = await fetch(alvo, { redirect: 'follow', cache: 'no-store' });

    if (!resposta.ok || !resposta.body) {
      return NextResponse.json({ error: 'Imagem indisponivel.' }, { status: 502 });
    }

    const tipo = resposta.headers.get('content-type') ?? '';
    if (!tipo.startsWith('image/')) {
      return NextResponse.json({ error: 'Conteudo nao e imagem.' }, { status: 502 });
    }

    return new NextResponse(resposta.body, {
      headers: {
        'Content-Type': tipo,
        // Miniatura de criativo nao muda; cachear evita repetir a volta.
        'Cache-Control': 'public, max-age=3600, s-maxage=86400',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Falha ao buscar a imagem.' }, { status: 502 });
  }
}
