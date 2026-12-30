/**
 * Painel principal: todas as BMs e contas, com triagem de risco no topo.
 *
 * Server Component: o token do usuario do sistema fica no servidor e nunca
 * chega ao navegador.
 */

import { listAllAdAccounts, ACCOUNT_STATUS, type AdAccount } from '@/lib/meta/accounts';
import {
  evaluateAll,
  formatCurrency,
  ratiosFromEnv,
  type BalanceAlert,
} from '@/lib/meta/balance';
import { MetaApiError } from '@/lib/meta/client';

export const dynamic = 'force-dynamic';

function Consumo({
  account,
  warnRatio,
  criticalRatio,
}: {
  account: AdAccount;
  warnRatio: number;
  criticalRatio: number;
}) {
  const cap = Number(account.spend_cap ?? 0);
  const spent = Number(account.amount_spent ?? 0);

  // Sem limite util: 0, ou o valor-sentinela gigante que a Meta grava quando
  // nao ha teto configurado. Trilho hachurado em vez de barra vazia.
  if (!cap || cap >= 1_000_000_000) {
    return (
      <span className="consumo">
        <span className="trilho indef" />
        <span className="rot">sem limite definido</span>
      </span>
    );
  }

  const ratio = Math.min(1, spent / cap);
  const pct = Math.round(ratio * 100);

  // Teto atingido com conta ativa: a Meta costuma elevar o cap junto com o
  // gasto, entao isso nao e risco de parada. Nao pinta de vermelho e nao
  // mostra "restam", que ficaria negativo.
  if (spent >= cap) {
    return (
      <span className="consumo">
        <span className="trilho">
          <span className="preenche" style={{ width: '100%' }} />
        </span>
        <span className="rot">limite atingido · conta ativa</span>
      </span>
    );
  }

  const nivel = ratio >= criticalRatio ? 'critico' : ratio >= warnRatio ? 'aviso' : '';

  return (
    <span className="consumo">
      <span className="trilho">
        <span className={`preenche ${nivel}`} style={{ width: `${pct}%` }} />
      </span>
      <span className="rot">
        {pct}% · restam {formatCurrency(Math.max(0, cap - spent), account.currency)}
      </span>
    </span>
  );
}

function Linha({
  account,
  warnRatio,
  criticalRatio,
}: {
  account: AdAccount;
  warnRatio: number;
  criticalRatio: number;
}) {
  const ativa = account.account_status === 1;
  const status = ACCOUNT_STATUS[account.account_status] ?? `Status ${account.account_status}`;

  return (
    <div className="linha">
      <div>
        <a className="linha-link" href={`/conta/${account.account_id}`}>
          <div className="nome">{account.name}</div>
        </a>
        <div className="meta mono">
          {account.account_id} ·{' '}
          <span className={`selo ${ativa ? 'ativa' : 'parada'}`}>{status}</span>
        </div>
      </div>
      <Consumo account={account} warnRatio={warnRatio} criticalRatio={criticalRatio} />
      <div className="valor">
        {formatCurrency(Number(account.amount_spent ?? 0), account.currency)}
        <span className="rot">gasto acumulado</span>
      </div>
    </div>
  );
}

function Risco({ alert }: { alert: BalanceAlert }) {
  return (
    <div className={`risco ${alert.level}`}>
      <span className="nome">{alert.accountName}</span>
      <span className="msg">{alert.message}</span>
      {alert.businessName && <span className="bm">{alert.businessName}</span>}
    </div>
  );
}

function SemToken() {
  return (
    <div className="aviso-box">
      <h3>Conecte sua Business Manager</h3>
      <p>
        O painel precisa do token do usuário do sistema para ler as contas. Gere o token e salve em{' '}
        <code>.env.local</code>:
      </p>
      <p className="mono">
        <code>META_SYSTEM_USER_TOKEN=EAAxxxxx...</code>
      </p>
      <p>
        O passo a passo está em <code>docs/setup-meta.md</code>. Para validar o token sem abrir o
        painel, rode <code>npm run meta:check</code>.
      </p>
    </div>
  );
}

function Falhou({ error }: { error: MetaApiError }) {
  const dica = error.isAuthError
    ? 'Token expirado ou revogado. Gere outro no usuário do sistema.'
    : error.isRateLimit
      ? 'Limite de chamadas atingido. Aguarde alguns minutos e recarregue.'
      : 'Confira as permissões ads_read e business_management do token.';

  return (
    <div className="aviso-box erro">
      <h3>A Meta recusou a consulta</h3>
      <p>
        <span className="mono">
          [{error.code}] {error.message}
        </span>
      </p>
      <p>{dica}</p>
    </div>
  );
}

export default async function Painel() {
  if (!process.env.META_SYSTEM_USER_TOKEN) {
    return (
      <main className="wrap">
        <header className="head">
          <div>
            <h1>Gestão de Anúncios</h1>
            <p className="sub">Contas de anúncio das BMs de clientes</p>
          </div>
        </header>
        <SemToken />
      </main>
    );
  }

  let businesses: Awaited<ReturnType<typeof listAllAdAccounts>>['businesses'] = [];
  let accounts: AdAccount[] = [];
  let erro: MetaApiError | null = null;

  try {
    const data = await listAllAdAccounts();
    businesses = data.businesses;
    accounts = data.accounts;
  } catch (e) {
    if (e instanceof MetaApiError) erro = e;
    else throw e;
  }

  const limites = ratiosFromEnv();
  const alerts = evaluateAll(accounts, limites);
  const riscos = alerts.filter((a) => a.level === 'critico' || a.level === 'aviso');
  const paradas = accounts.filter((a) => a.account_status !== 1).length;

  return (
    <main className="wrap">
      <header className="head">
        <div>
          <h1>Gestão de Anúncios</h1>
          <p className="sub">Contas de anúncio das BMs de clientes</p>
        </div>
        {!erro && (
          <div className="counts">
            <div className="count">
              <span className="n">{businesses.length}</span>
              <span className="l">BMs</span>
            </div>
            <div className="count">
              <span className="n">{accounts.length}</span>
              <span className="l">Contas</span>
            </div>
            <div className={`count ${riscos.length ? 'alerta' : ''}`}>
              <span className="n">{riscos.length}</span>
              <span className="l">Atenção</span>
            </div>
            <div className={`count ${paradas ? 'alerta' : ''}`}>
              <span className="n">{paradas}</span>
              <span className="l">Paradas</span>
            </div>
            <a className="sair" href="/sair">
              Sair
            </a>
          </div>
        )}
      </header>

      {erro && <Falhou error={erro} />}

      {!erro && riscos.length > 0 && (
        <section className="triagem">
          <h2>Precisam de atenção</h2>
          {riscos.map((a) => (
            <Risco key={a.accountId} alert={a} />
          ))}
        </section>
      )}

      {!erro &&
        businesses.map((bm) => {
          const doBm = accounts.filter((a) => a.businessId === bm.id);
          if (doBm.length === 0) return null;

          return (
            <section className="grupo" key={bm.id}>
              <h2>
                {bm.name}
                <span className="id">{bm.id}</span>
              </h2>
              {doBm.map((a) => (
                <Linha
                  key={a.id}
                  account={a}
                  warnRatio={limites.warnRatio}
                  criticalRatio={limites.criticalRatio}
                />
              ))}
            </section>
          );
        })}

      {!erro && accounts.length === 0 && (
        <div className="aviso-box">
          <h3>Nenhuma conta visível</h3>
          <p>
            O token é válido, mas o usuário do sistema não tem contas de anúncio atribuídas. Atribua
            as contas em Configurações da Empresa → Usuários do sistema → Ativos atribuídos.
          </p>
        </div>
      )}
    </main>
  );
}
