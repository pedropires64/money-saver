# Open Banking (Enable Banking) — configuração

Ligação de leitura às tuas próprias contas, através da Enable Banking em
**modo restrito** (gratuito, só contas próprias).

## 1. Control Panel da Enable Banking

1. Cria conta em <https://enablebanking.com/> e abre o **Control Panel**.
2. **Registar a aplicação**: cria uma aplicação nova em ambiente de produção,
   modo restrito. O painel gera uma chave privada e descarrega um ficheiro
   `<application-id>.pem`. O nome do ficheiro sem `.pem` é o **application ID**.
   Guarda o ficheiro fora do repositório (ex. no gestor de passwords); nunca o
   ponhas na pasta do projeto.
3. **Redirect URL**: na aplicação, autoriza exatamente
   `https://<o-teu-domínio>.vercel.app/api/bank/callback`
   (o mesmo valor que vais pôr em `BANK_REDIRECT_URL`; tem de ser https e
   igual carácter a carácter).
4. **Ligar as tuas contas**: no modo restrito, na secção de contas da
   aplicação, acrescenta as tuas contas (Revolut, Caixa Geral…). Esta lista é
   só uma lista de autorização: a app continua a ter de pedir o
   consentimento a cada banco, e o banco só devolve as contas que estão nesta
   lista.

## 2. Variáveis de ambiente no Vercel

Project → Settings → Environment Variables (ambiente **Production**). Nenhuma
leva o prefixo `NEXT_PUBLIC_`, por isso nunca vão para o browser.

| Variável | Valor |
|---|---|
| `ENABLE_BANKING_APP_ID` | o application ID (nome do ficheiro `.pem` sem extensão) |
| `ENABLE_BANKING_PRIVATE_KEY` | o conteúdo inteiro do ficheiro `.pem`, incluindo as linhas `-----BEGIN PRIVATE KEY-----` e `-----END PRIVATE KEY-----`. Cola com as quebras de linha; se o campo só aceitar uma linha, troca cada quebra por `\n` |
| `BANK_ENCRYPTION_KEY` | 32 bytes aleatórios em base64 — gera no Terminal com `openssl rand -base64 32`. **Não a mudes depois**: as ligações existentes deixam de poder ser terminadas e tens de ligar os bancos de novo |
| `BANK_REDIRECT_URL` | `https://<o-teu-domínio>.vercel.app/api/bank/callback` |
| `BANK_SYNC_USER_IDS` | o teu id de utilizador do Supabase (Supabase → Authentication → Users → o teu utilizador → UID). Vários separados por vírgulas |
| `SUPABASE_SECRET_KEY` | já deves ter (usada também pela cache de mercado) |
| `CRON_SECRET` | segredo da sincronização automática: letras e números, pelo menos 16 caracteres (ex. `openssl rand -hex 24`). O Vercel envia-o sozinho aos crons |

Depois de as acrescentar, faz **Redeploy** para entrarem em vigor.

Para testar em local seria igual no `.env.local`, mas o callback tem de ser
https e estar autorizado no Control Panel — o mais simples é testar sempre no
Vercel.

## 3. Base de dados

Corre no Supabase (SQL Editor) o ficheiro
`supabase/migrations/20261112000000_bank_sync.sql`.

## 4. Ligar um banco

Faz a ligação **no Safari, com sessão iniciada na app** (não na app
instalada no ecrã principal: o banco volta para o Safari no fim, e a app
instalada não partilha a sessão com ele).

1. Safari → o teu domínio do Vercel → inicia sessão.
2. Definições → Bancos → **Ligar um banco** → país → banco → **Continuar no banco**.
3. Aprova no banco. Voltas a uma página "Banco ligado", que já fez a primeira
   sincronização completa.
4. Volta à app → Definições → Bancos e associa cada conta do banco a uma
   conta da app (fica guardado; numa renovação a associação mantém-se).

### Revolut

- País: **Lituânia (Revolut)** — a Revolut está na Enable Banking como
  `LT`, mesmo com IBAN português.
- Uma ligação devolve várias contas (EUR, CHF, cofres). Os cofres podem vir
  sem IBAN. Associa a EUR à "Revolut EUR" e a CHF à "Revolut CHF"; deixa por
  associar as que não usas.
- Histórico: cerca de 2 anos na primeira sincronização.

### Caixa Geral

- País: **Portugal**; procura o nome da Caixa Geral de Depósitos na lista
  (o nome exato é o que a Enable Banking devolve).
- Não verificado ainda com este banco: o histórico disponível e os campos
  enviados (no BPI vinham ~90 dias e sem nome da contraparte). Vê as
  contagens em Definições → Bancos depois da primeira sincronização.

## 5. Sincronização

- **Automática**: 3 vezes por dia, pelos crons do Vercel em `vercel.json`
  (`0 6`, `0 12`, `0 19` em UTC = 07h, 13h e 20h em Zurique no inverno; 08h,
  14h e 21h no verão). No plano Hobby cada cron corre uma vez por dia, a
  qualquer minuto dentro dessa hora. Máximo de 3 recolhas automáticas por
  conta e por dia (o banco permite 4).
- **Manual**: Definições → Bancos → **Atualizar**. Leva os dados do teu
  browser ao banco (cabeçalhos PSU), por isso não conta para o limite
  diário; nada disso é guardado. No máximo uma vez por minuto por conta.
- Para ver se os crons correm: Vercel → o projeto → Schedules → Cron Jobs →
  View Logs (cada execução regista só contagens e códigos de erro).

## 6. Consentimento

Dura até 180 dias (o máximo de cada banco). Em Definições → Bancos aparece a
data de fim e um aviso 14 dias antes; **Renovar** faz uma ligação nova ao
mesmo banco (no Safari), que substitui a anterior sem perder o histórico.
**Remover** termina o consentimento no banco; as transações já recolhidas
ficam guardadas.
