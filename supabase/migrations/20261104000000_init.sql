-- Migração inicial — schema completo da app, multi-utilizador, com Row Level
-- Security. Corre-se uma única vez num projeto Supabase vazio (SQL Editor →
-- colar tudo → Run).
--
-- Regras comuns:
-- • Cada tabela "de um utilizador" tem user_id com default auth.uid() — o
--   browser nunca o envia, a BD preenche-o com o utilizador da sessão.
-- • As foreign keys entre tabelas incluem sempre o user_id (ex.
--   (user_id, account_id) → accounts(user_id, id)): uma linha só pode
--   apontar para outra do MESMO utilizador, mesmo que alguém adivinhe um id.
-- • "on delete set null (coluna)" (Postgres 15+) anula só essa coluna e
--   nunca o user_id — é o que mantém as transações como "Sem conta" quando a
--   conta é apagada.
-- • Valores em dinheiro: numeric com 2 casas, nunca float.

-- ─────────────────────────────────────────────────────────────────────────
-- Contas
-- ─────────────────────────────────────────────────────────────────────────
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  -- saldo de partida — o saldo atual é sempre calculado (starting_balance +
  -- movimentos a partir de start_date, ver src/lib/balance.ts), nunca guardado.
  starting_balance numeric(12, 2) not null default 0,
  start_date date not null,
  type text not null check (type in ('bank', 'cash', 'invest', 'receive')),
  currency text not null default 'EUR' check (currency in ('EUR', 'CHF')),
  -- opcional — se vazio, a app usa o emoji por omissão do "type" (ver src/lib/emoji.ts)
  emoji text,
  created_at timestamptz not null default now(),
  -- alvo das foreign keys compostas das outras tabelas
  unique (user_id, id),
  unique (user_id, name, currency)
);

-- ─────────────────────────────────────────────────────────────────────────
-- Pagamentos recorrentes
-- ─────────────────────────────────────────────────────────────────────────
create table public.recurring_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  -- magnitude positiva — é sempre uma saída
  amt numeric(12, 2) not null check (amt > 0),
  currency text not null default 'EUR' check (currency in ('EUR', 'CHF')),
  cat text not null,
  frequency text not null check (frequency in ('monthly', 'yearly')),
  day int not null check (day between 1 and 31),
  month int check (month between 1 and 12),
  icon text not null,
  color text not null,
  active boolean not null default true,
  -- conta usada por "Marcar como pago" — opcional
  default_account_id uuid,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  check (frequency <> 'yearly' or month is not null),
  foreign key (user_id, default_account_id)
    references public.accounts (user_id, id) on delete set null (default_account_id)
);

-- ─────────────────────────────────────────────────────────────────────────
-- Posições de investimento
-- ─────────────────────────────────────────────────────────────────────────
create table public.positions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- conta de investimento "dona" desta posição — apagar a conta apaga as
  -- posições (e o histórico delas), ao contrário das transações.
  account_id uuid not null,
  name text not null check (length(btrim(name)) > 0),
  type text not null check (type in ('etf', 'stock', 'fund', 'pillar3a', 'crypto', 'other')),
  ticker text,
  -- símbolo exato na fonte de dados de mercado (ex. "0SWE.XETRA") — diferente
  -- de `ticker` (rótulo mostrado ao utilizador).
  market_symbol text,
  -- moeda de cotação do ticker (pode ser USD); current_value é sempre EUR/CHF.
  quote_currency text check (quote_currency in ('EUR', 'CHF', 'USD')),
  currency text not null default 'EUR' check (currency in ('EUR', 'CHF')),
  units numeric(16, 6) check (units >= 0),
  current_value numeric(14, 2) not null default 0 check (current_value >= 0),
  value_source text not null default 'manual' check (value_source in ('manual', 'market')),
  last_updated date not null,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, account_id)
    references public.accounts (user_id, id) on delete cascade
);

-- Um registo por posição e por dia sempre que o valor é atualizado (manual
-- ou por preço de mercado) — alimenta o gráfico de evolução. Uma segunda
-- atualização no mesmo dia substitui a primeira (upsert em src/lib/db.ts).
create table public.position_value_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position_id uuid not null,
  date date not null,
  value numeric(14, 2) not null check (value >= 0),
  source text not null check (source in ('manual', 'market')),
  created_at timestamptz not null default now(),
  unique (position_id, date),
  foreign key (user_id, position_id)
    references public.positions (user_id, id) on delete cascade
);

-- ─────────────────────────────────────────────────────────────────────────
-- Transações
-- ─────────────────────────────────────────────────────────────────────────
create table public.transactions (
  id bigint primary key generated always as identity,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- "desc" é palavra reservada em SQL — entre aspas para manter o nome do
  -- campo igual ao do tipo Transaction.
  "desc" text not null,
  cat text not null,
  -- valor original — alimenta estatísticas/categorias/orçamento, nunca é
  -- convertido/alterado por causa de uma conta (ver account_amt abaixo).
  amt numeric(12, 2) not null,
  date date not null,
  currency text not null default 'EUR' check (currency in ('EUR', 'CHF')),
  txn_type text not null default 'expense'
    check (txn_type in ('expense', 'income', 'adjustment', 'transfer')),
  -- null = "Sem conta". Se a conta for apagada a transação fica "Sem conta",
  -- nunca é apagada.
  account_id uuid,
  -- só quando currency é diferente da moeda da conta — o valor realmente
  -- debitado/creditado nela
  account_amt numeric(12, 2),
  -- só em transferências (account_id = conta de origem)
  to_account_id uuid,
  to_amt numeric(12, 2),
  -- só num "Investir" com posição indicada — daqui vem o "valor investido"
  to_position_id uuid,
  -- preenchido por "marcar como pago" num pagamento recorrente; fica a null
  -- se o pagamento for eliminado (a transação mantém-se no histórico)
  recurring_id uuid,
  created_at timestamptz not null default now(),
  foreign key (user_id, account_id)
    references public.accounts (user_id, id) on delete set null (account_id),
  foreign key (user_id, to_account_id)
    references public.accounts (user_id, id) on delete set null (to_account_id),
  foreign key (user_id, to_position_id)
    references public.positions (user_id, id) on delete set null (to_position_id),
  foreign key (user_id, recurring_id)
    references public.recurring_payments (user_id, id) on delete set null (recurring_id)
);

-- ─────────────────────────────────────────────────────────────────────────
-- Orçamentos, definições e índices seguidos (uma linha/conjunto por utilizador)
-- ─────────────────────────────────────────────────────────────────────────
create table public.budgets (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- id da categoria (constantes CATS em src/lib/constants.ts — sem tabela)
  cat text not null,
  amount numeric(12, 2) not null default 0 check (amount >= 0),
  primary key (user_id, cat)
);

-- Preferências sincronizadas entre aparelhos. A existência desta linha marca
-- também o fim do primeiro uso (ecrã de boas-vindas) — é a última coisa que
-- o onboarding grava.
create table public.app_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  display_currency text not null default 'EUR' check (display_currency in ('EUR', 'CHF')),
  budget_currency text not null default 'CHF' check (budget_currency in ('EUR', 'CHF')),
  -- taxa EUR→CHF fixada à mão; null = usar a taxa do dia
  manual_rate numeric(12, 6) check (manual_rate > 0),
  -- limite mensal total, independente dos orçamentos por categoria
  overall_budget numeric(12, 2) check (overall_budget >= 0),
  created_at timestamptz not null default now()
);

-- Índices de mercado mostrados na página Investimentos.
create table public.tracked_indices (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  symbol text not null check (length(btrim(symbol)) > 0),
  label text not null,
  "order" int not null default 0,
  primary key (user_id, symbol)
);

-- ─────────────────────────────────────────────────────────────────────────
-- Dados partilhados entre utilizadores (sem user_id) — escritos só pelo
-- servidor (rotas em src/app/api/ com a secret key, que ignora o RLS).
-- ─────────────────────────────────────────────────────────────────────────

-- Taxas de câmbio do dia (api.frankfurter.dev): EUR→CHF e USD→EUR/CHF.
create table public.exchange_rates (
  date date not null,
  base text not null check (base in ('EUR', 'CHF', 'USD')),
  quote text not null check (quote in ('EUR', 'CHF', 'USD')),
  rate numeric(12, 6) not null check (rate > 0),
  fetched_at timestamptz not null default now(),
  primary key (date, base, quote),
  check (base <> quote)
);

-- Cache de preços de mercado (EODHD) por símbolo — sobrevive aos arranques a
-- frio do servidor (no Vercel a memória não dura), poupando créditos diários.
create table public.market_quotes (
  symbol text primary key,
  price numeric(18, 6) not null,
  change_pct numeric(10, 4) not null default 0,
  quote_date date not null,
  fetched_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────────────────
-- Índices nas colunas usadas para filtrar/juntar
-- (as chaves primárias/unique acima já cobrem user_id em accounts,
-- recurring_payments, positions, budgets, app_settings e tracked_indices)
-- ─────────────────────────────────────────────────────────────────────────
create index transactions_user_date_idx on public.transactions (user_id, date desc);
create index transactions_account_idx on public.transactions (user_id, account_id);
create index transactions_to_account_idx on public.transactions (user_id, to_account_id);
create index transactions_to_position_idx on public.transactions (user_id, to_position_id);
create index transactions_recurring_idx on public.transactions (user_id, recurring_id);
create index recurring_payments_account_idx on public.recurring_payments (user_id, default_account_id);
create index positions_account_idx on public.positions (user_id, account_id);
create index position_value_history_user_idx on public.position_value_history (user_id, position_id, date);

-- ─────────────────────────────────────────────────────────────────────────
-- Row Level Security
-- ─────────────────────────────────────────────────────────────────────────

-- Tabelas de um utilizador: cada pessoa só lê, cria, altera e apaga as suas
-- próprias linhas. (select auth.uid()) em vez de auth.uid() — o Postgres
-- avalia-o uma vez por pedido e não uma vez por linha.
do $$
declare
  t text;
begin
  foreach t in array array[
    'accounts', 'recurring_payments', 'positions', 'position_value_history',
    'transactions', 'budgets', 'app_settings', 'tracked_indices'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);

    execute format(
      'create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)',
      t || '_select_own', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)',
      t || '_insert_own', t);
    -- with check impede também mudar o user_id de uma linha para outra pessoa
    execute format(
      'create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
      t || '_update_own', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)',
      t || '_delete_own', t);
  end loop;
end
$$;

-- exchange_rates: qualquer utilizador autenticado lê; ninguém escreve pelo
-- browser (não há política de insert/update/delete) — só o servidor.
alter table public.exchange_rates enable row level security;
revoke all on table public.exchange_rates from anon, authenticated;
grant select on table public.exchange_rates to authenticated;
create policy exchange_rates_select_authenticated on public.exchange_rates
  for select to authenticated using (true);

-- market_quotes: RLS ativo e nenhuma política — inacessível pelo browser;
-- só a rota /api/market-data (secret key) lê e escreve.
alter table public.market_quotes enable row level security;
revoke all on table public.market_quotes from anon, authenticated;

-- A secret key (role service_role) ignora o RLS, mas precisa das permissões
-- de tabela — explícitas, para não depender dos defaults do projeto.
grant select, insert, update, delete on table public.exchange_rates, public.market_quotes to service_role;
