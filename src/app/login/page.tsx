/**
 * Tela de login do painel.
 *
 * Formulario HTML comum apontando para /api/login: o navegador segue o
 * redirect sozinho, e o login funciona mesmo sem JavaScript.
 */

export const dynamic = 'force-dynamic';

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string; de?: string }>;
}) {
  const { erro, de } = await searchParams;

  return (
    <main className="login-wrap">
      <form className="login" action="/api/login" method="post">
        <h1>Gestão de Anúncios</h1>
        <p className="sub">Contas de anúncio das BMs de clientes</p>

        <label htmlFor="usuario">Usuário</label>
        <input
          id="usuario"
          name="usuario"
          type="text"
          autoComplete="username"
          defaultValue="admin"
          spellCheck={false}
        />

        <label htmlFor="senha">Senha</label>
        <input
          id="senha"
          name="senha"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
        />

        <input type="hidden" name="de" value={de ?? '/'} />

        {erro === 'config' ? (
          <p className="erro" role="alert">
            O painel está sem senha configurada. Defina PAINEL_SENHA no ambiente.
          </p>
        ) : erro ? (
          <p className="erro" role="alert">
            Senha incorreta. Tente de novo.
          </p>
        ) : null}

        <button type="submit">Entrar</button>
      </form>
    </main>
  );
}
