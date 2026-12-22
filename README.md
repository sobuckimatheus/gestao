# Sistema Gestão — Painel de Anúncios

Painel de controle das contas de anúncio das BMs de clientes, lendo direto da
Meta Marketing API (Graph API v27.0).

**Somente leitura.** Nenhuma rota escreve na Meta.

## Rodar local

```bash
npm install
cp .env.example .env.local   # preencha o token
npm run meta:check           # valida o acesso sem subir o servidor
npm run dev
```

## Variáveis de ambiente

| Variável | Obrigatória | Para quê |
|---|---|---|
| `META_SYSTEM_USER_TOKEN` | sim | Token do usuário do sistema |
| `META_BUSINESS_ID` | sim | ID da BM principal — `/me/businesses` volta vazio para usuário do sistema |
| `META_WARN_RATIO` | não | Corte de aviso (padrão `0.8`) |
| `META_CRITICAL_RATIO` | não | Corte de crítico (padrão `0.95`) |
| `PAINEL_SENHA` | em produção | Senha da tela de login (`/login`) |
| `CRON_SECRET` | em produção | Protege as rotas `/api/*` (`Authorization: Bearer <segredo>`) |

Setup da Meta passo a passo: [docs/setup-meta.md](docs/setup-meta.md).

## Rotas

| Rota | O que faz |
|---|---|
| `/` | Painel: BMs, contas e triagem de risco |
| `/login` | Tela de login (usuário e senha) |
| `/sair` | Encerra a sessão |
| `/api/meta/accounts` | Inventário completo em JSON |
| `/api/meta/insights?account=X&level=campaign` | Métricas (níveis: account, campaign, adset, ad) |
| `/api/meta/balance?only=risco` | Alertas, com `mensagem` pronta para automação |

## Deploy na Vercel

As variáveis de ambiente precisam ser cadastradas em Settings → Environment
Variables. O `.env.local` **não** vai para o git.
