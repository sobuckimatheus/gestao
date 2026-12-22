# Setup do app na Meta

Guia para conectar o sistema às BMs de clientes. Siga na ordem — cada passo
depende do anterior.

Contexto deste projeto: **BM principal (agência) + 6–7 BMs de clientes
compartilhadas**. Isso define o tipo de acesso exigido (ver passo 5).

---

## 1. Criar o app

1. Acesse [developers.facebook.com/apps](https://developers.facebook.com/apps) → **Criar app**
2. Caso de uso: **Outro** → Tipo: **Empresa**
3. Em **Empresa**, vincule à sua **BM principal** (a da agência)
4. No painel do app, adicione o produto **API de Marketing**

> Vincular o app à BM no momento da criação evita retrabalho: mudar depois
> costuma exigir recriar o app.

---

## 2. Criar o usuário do sistema

O token não deve ser o seu pessoal — ele expira e morre junto com sua senha.

1. [business.facebook.com/settings](https://business.facebook.com/settings) → **Usuários** → **Usuários do sistema**
2. **Adicionar** → nome (ex.: `sistema-gestao-ads`) → função **Administrador**
3. Em **Ativos atribuídos**, atribua **cada conta de anúncio** que o sistema vai ler
   - Permissão mínima para o painel: **Ver desempenho**
   - Para ler forma de pagamento (`funding_source_details`): **Gerenciar conta de anúncios**

---

## 2.1 Acesso às BMs de clientes (passo que trava quase todo mundo)

**O problema:** ser adicionado *como pessoa* na BM do cliente **não** dá acesso
ao usuário do sistema. São dois mundos separados:

| O que você provavelmente tem | O que o sistema precisa |
|---|---|
| **Você** foi adicionado como usuário na BM do cliente | A conta foi compartilhada **com a sua BM** como parceira |

O usuário do sistema é um robô que pertence à **sua** BM. Ele só enxerga o que a
sua BM possui ou o que foi compartilhado com ela como empresa. Acesso pessoal
não é herdado — e é por isso que as contas não aparecem na lista de ativos.

**A solução:** o cliente adiciona a sua BM como **Parceira**. Aí a conta passa a
constar em `/{bm}/client_ad_accounts` com `access_type: AGENCY`, que é
exatamente o edge que este projeto já lê.

### Quem faz: o cliente, na BM dele

1. Configurações do portfólio empresarial → **Usuários** → **Parceiros**
2. **Adicionar** → *Dar a um parceiro acesso aos seus ativos*
3. Informar o ID da sua BM: **`954337343048902`**
4. Selecionar a conta de anúncio e a permissão:
   - **Ver desempenho** — suficiente para o painel de métricas e alerta de saldo
   - **Gerenciar campanhas** — necessário depois, para subir e pausar anúncios

### Texto pronto para mandar ao cliente

> Oi! Para eu gerenciar seus anúncios pelo nosso sistema, preciso que você
> adicione nossa empresa como parceira na sua Business Manager. É rápido:
>
> 1. Acesse business.facebook.com/settings
> 2. Menu **Usuários** → **Parceiros** → botão **Adicionar**
> 3. Escolha **Dar a um parceiro acesso aos seus ativos**
> 4. Cole este ID: **954337343048902**
> 5. Selecione a conta de anúncio e marque **Gerenciar campanhas**
>
> Isso não dá acesso a nada além do que você selecionar, e você pode remover
> quando quiser.

### Limites que valem saber

- Quem tem acesso de parceiro **não pode repassar** o ativo a uma terceira
  empresa. Se a conta estiver na BM de uma agência anterior, resolva a posse
  antes.
- Se o cliente não puder adicionar parceiro, a alternativa é a conta ser
  **transferida** para a sua BM — mas aí a posse muda de mãos, o que nem todo
  cliente aceita.
- Rode `npm run meta:check` depois de cada cliente liberar: a conta aparece
  marcada como `cliente` assim que o compartilhamento é feito.

---

## 2.2 Vincular o usuário do sistema ao app

Antes de gerar o token, o usuário do sistema precisa de uma **função dentro do
app**. Sem isso a Meta recusa com:

> *Atribua uma função do app ao usuário do sistema ou selecione outro app para
> continuar.*

**Pela BM** (Usuários do sistema → selecione o usuário):

1. **Adicionar ativos** → categoria **Apps**
2. Selecione o app → ative **Desenvolver app**
3. **Salvar alterações**

**Ou pelo app** (developers.facebook.com → seu app):

1. **Funções do app** → **Funções** → **Adicionar pessoas**
2. Escolha **Usuários do sistema** → selecione o usuário → **Desenvolvedor**

É a mesma ligação vista das duas pontas; faça por onde for mais fácil.

---

## 3. Gerar o token

1. No usuário do sistema → **Gerar novo token**
2. Selecione o app criado no passo 1
3. Permissões necessárias:
   - `ads_read` — leitura de métricas e contas
   - `business_management` — listar BMs e contas compartilhadas
   - `ads_management` — **somente** quando for subir/pausar anúncios (etapa futura)
4. Marque **o token nunca expira** se a opção estiver disponível
5. Copie o token e salve em `.env.local`:

```
META_SYSTEM_USER_TOKEN=EAAxxxxx...
META_BUSINESS_ID=954337343048902
```

> `META_BUSINESS_ID` é **obrigatório** para token de usuário do sistema: o edge
> `/me/businesses` volta vazio para ele, e sem o ID o painel não acha a BM.

> O token aparece **uma única vez**. Perdeu, gera outro.

---

## 4. Validar o acesso

Com o servidor rodando (`npm run dev`):

```bash
curl -s localhost:3000/api/meta/accounts | head -40
```

Ou direto na Graph API, sem subir o projeto:

```bash
curl -s "https://graph.facebook.com/v27.0/me/businesses?fields=id,name&access_token=$META_SYSTEM_USER_TOKEN"
```

Esperado: as BMs listadas. Se vier vazio, o usuário do sistema não tem acesso
a nenhuma BM — volte ao passo 2.

---

## 5. Acesso avançado (obrigatório neste caso)

Como as contas são **de clientes**, e não próprias, a Meta exige **Acesso
Avançado** na API de Marketing. O acesso padrão só alcança contas da própria BM.

- App → **Revisão do app** → **Permissões e recursos**
- Solicite **Acesso Avançado** para `ads_read` e `business_management`
- Exige: política de privacidade publicada, descrição do uso e, em geral, um
  vídeo mostrando o fluxo

**Pré-requisito de volume:** para subir do nível inicial, a Meta pede
**500 chamadas bem-sucedidas em 15 dias, com menos de 15% de erro**. Por isso o
painel de leitura vem primeiro — ele gera naturalmente esse histórico enquanto
você usa.

---

## 6. Publicar o app (antes de subir criativos)

Enquanto o app estiver em **modo de desenvolvimento**, a Meta **recusa anúncios
cujo criativo foi criado por ele**. Publique o app antes da etapa de upload de
criativo. Para o painel de leitura, modo de desenvolvimento funciona.

---

## Armadilhas conhecidas

| Sintoma | Causa provável |
|---|---|
| `/me/businesses` vazio com token válido | **Normal** para usuário do sistema: ele *pertence* à BM em vez de ser membro. Defina `META_BUSINESS_ID` em `.env.local` |
| Conta sempre em 100% do limite | A Meta eleva o `spend_cap` junto com o gasto. Com a conta ativa, não é risco de parada |
| Contas de cliente não aparecem para atribuir | Você foi adicionado **como pessoa** na BM do cliente; falta ele adicionar sua BM como **Parceira** (passo 2.1) |
| Contas de cliente não vêm na API | Lendo só `owned_ad_accounts`; é preciso `client_ad_accounts` |
| `balance` parece errado | `balance` é valor **devido**, não saldo disponível |
| Erro 200 em `funding_source_details` | Falta permissão **MANAGE** naquela conta |
| Erro 4 / 17 / 80000+ | Rate limit — o cliente já faz backoff automático |
| Erro 190 | Token expirado ou revogado — gere outro |
| "Atribua uma função do app ao usuário do sistema" | Usuário do sistema sem função no app (passo 2.2) |
| Criativo recusado | App em modo de desenvolvimento (passo 6) |

---

## Segurança

- `META_SYSTEM_USER_TOKEN` fica **apenas** em `.env.local`, nunca no git
- O token dá acesso de leitura a **todas** as contas de clientes atribuídas
- Nenhuma rota deste projeto escreve na Meta — a escrita entra depois, com
  confirmação explícita e teto de verba por conta
