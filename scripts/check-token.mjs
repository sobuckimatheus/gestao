#!/usr/bin/env node
/**
 * Valida o token do usuario do sistema direto na Graph API.
 *
 * Roda sem subir o Next, para diagnosticar acesso antes de abrir o painel:
 *   npm run meta:check
 */

const VERSION = 'v27.0';
const BASE = `https://graph.facebook.com/${VERSION}`;
const token = process.env.META_SYSTEM_USER_TOKEN;

const STATUS = {
  1: 'Ativa',
  2: 'Desativada',
  3: 'Pagamento pendente',
  7: 'Em revisao',
  9: 'Periodo de graca',
  100: 'Fechada',
};

if (!token) {
  console.error('\n  META_SYSTEM_USER_TOKEN nao encontrado em .env.local');
  console.error('  Veja docs/setup-meta.md\n');
  process.exit(1);
}

async function get(path, params = {}) {
  const url = new URL(`${BASE}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json();

  if (!res.ok) {
    const e = body?.error ?? {};
    throw new Error(`[${e.code ?? res.status}] ${e.message ?? 'erro desconhecido'}`);
  }
  return body;
}

const money = (cents, currency) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(Number(cents || 0) / 100);

try {
  console.log(`\n  Graph API ${VERSION}\n`);

  const me = await get('me', { fields: 'id,name' });
  console.log(`  Usuario do sistema: ${me.name} (${me.id})`);

  // /me/businesses volta vazio para usuario do sistema: ele PERTENCE a BM em
  // vez de ser membro dela. Por isso tentamos tambem o ID configurado.
  const businesses = [];
  const vistos = new Set();

  try {
    const { data = [] } = await get('me/businesses', { fields: 'id,name', limit: 50 });
    for (const b of data) {
      if (!vistos.has(b.id)) { vistos.add(b.id); businesses.push(b); }
    }
  } catch {
    // esperado para token de usuario do sistema
  }

  const configurada = process.env.META_BUSINESS_ID;
  if (configurada && !vistos.has(configurada)) {
    try {
      const bm = await get(configurada, { fields: 'id,name' });
      vistos.add(bm.id);
      businesses.push(bm);
    } catch (e) {
      console.log(`  Aviso: META_BUSINESS_ID=${configurada} nao respondeu (${e.message})\n`);
    }
  }

  console.log(`  BMs visiveis: ${businesses.length}\n`);

  if (businesses.length === 0) {
    console.log('  Nenhuma BM encontrada.');
    console.log('  Defina META_BUSINESS_ID=<id da sua BM> em .env.local');
    console.log('  Veja docs/setup-meta.md\n');
    process.exit(1);
  }

  const fields = 'account_id,name,account_status,currency,spend_cap,amount_spent';
  let total = 0;
  let atencao = 0;

  for (const bm of businesses) {
    console.log(`  ${bm.name}  [${bm.id}]`);

    const contas = new Map();
    for (const edge of ['owned_ad_accounts', 'client_ad_accounts']) {
      try {
        const { data = [] } = await get(`${bm.id}/${edge}`, { fields, limit: 100 });
        for (const c of data) contas.set(c.account_id, { ...c, edge });
      } catch {
        // Sem acesso a este edge nesta BM: normal em BM de cliente.
      }
    }

    if (contas.size === 0) {
      console.log('      sem contas visiveis\n');
      continue;
    }

    for (const c of contas.values()) {
      total++;
      const st = STATUS[c.account_status] ?? `status ${c.account_status}`;
      const cap = Number(c.spend_cap || 0);
      const spent = Number(c.amount_spent || 0);

      // cap >= 1e9 e sentinela da Meta, nao limite real.
      let extra = 'sem limite definido';
      if (cap > 0 && cap < 1e9) {
        const pct = Math.round((spent / cap) * 100);
        if (spent >= cap) {
          // Teto atingido com conta ativa: a Meta costuma elevar o cap junto
          // com o gasto. Nao conta como alerta.
          extra = 'limite atingido (conta segue ativa)';
        } else {
          extra = `${pct}% do limite - restam ${money(cap - spent, c.currency)}`;
          if (pct >= 80) atencao++;
        }
      }
      if (c.account_status !== 1) atencao++;

      const marca = c.account_status !== 1 ? '!' : ' ';
      const origem = c.edge === 'client_ad_accounts' ? 'cliente' : 'propria';
      console.log(`    ${marca} ${c.name}`);
      console.log(`        ${c.account_id} - ${st} - ${origem} - ${extra}`);
    }
    console.log();
  }

  console.log(`  Total: ${total} conta(s) em ${businesses.length} BM(s)`);
  if (atencao > 0) console.log(`  Precisam de atencao: ${atencao}`);
  console.log();
} catch (error) {
  console.error(`\n  Falhou: ${error.message}`);
  if (error.message.includes('[190]')) {
    console.error('  Token expirado ou revogado. Gere outro (passo 3).');
  } else if (error.message.includes('[200]') || error.message.includes('[10]')) {
    console.error('  Permissao insuficiente. Confira ads_read e business_management.');
  }
  console.error();
  process.exit(1);
}
