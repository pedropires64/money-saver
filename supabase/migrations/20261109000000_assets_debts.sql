-- Bens físicos (imóveis, veículos, outros) e dívidas no Património.
-- Corre-se uma vez, depois de 20261104000000_init.sql (SQL Editor → colar
-- tudo → Run). Segue as mesmas regras da migração inicial: user_id com
-- default auth.uid(), foreign keys compostas (user_id, …), dinheiro em
-- numeric com 2 casas, RLS com as 4 políticas "_own".

-- ─────────────────────────────────────────────────────────────────────────
-- Bens
-- ─────────────────────────────────────────────────────────────────────────
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  type text not null check (type in ('property', 'vehicle', 'other')),
  currency text not null default 'EUR' check (currency in ('EUR', 'CHF')),
  purchase_value numeric(14, 2) not null check (purchase_value >= 0),
  purchase_date date not null,
  -- atualizado à mão; cada atualização grava também um registo em
  -- asset_value_history (gráfico de evolução)
  current_value numeric(14, 2) not null check (current_value >= 0),
  last_updated date not null,
  notes text,
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

-- Um registo por bem e por dia — tal como position_value_history, uma
-- segunda atualização no mesmo dia substitui a primeira (upsert em db.ts).
create table public.asset_value_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  asset_id uuid not null,
  date date not null,
  value numeric(14, 2) not null check (value >= 0),
  created_at timestamptz not null default now(),
  unique (asset_id, date),
  foreign key (user_id, asset_id)
    references public.assets (user_id, id) on delete cascade
);

-- ─────────────────────────────────────────────────────────────────────────
-- Dívidas
-- ─────────────────────────────────────────────────────────────────────────
create table public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  type text not null check (type in ('mortgage', 'car_loan', 'other')),
  currency text not null default 'EUR' check (currency in ('EUR', 'CHF')),
  -- ponto de partida — o valor em dívida atual é sempre calculado
  -- (starting_amount menos o capital das prestações pagas a partir de
  -- start_date, ver src/lib/assets.ts), nunca guardado. Corrigir o valor à
  -- mão define um novo ponto de partida.
  starting_amount numeric(14, 2) not null check (starting_amount >= 0),
  start_date date not null,
  monthly_payment numeric(12, 2) check (monthly_payment > 0),
  -- TAN em % (ex. 3.2). null = cada prestação abate por inteiro.
  annual_rate numeric(6, 3) check (annual_rate >= 0 and annual_rate < 100),
  -- bem associado (ex. o imóvel do crédito à habitação) — se o bem for
  -- apagado, a dívida mantém-se sem bem
  asset_id uuid,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, asset_id)
    references public.assets (user_id, id) on delete set null (asset_id)
);

-- ─────────────────────────────────────────────────────────────────────────
-- Ligações nas tabelas existentes
-- ─────────────────────────────────────────────────────────────────────────

-- Pagamento recorrente da prestação de uma dívida — as transações dele
-- (recurring_id) são as prestações pagas. Apagar a dívida mantém o
-- pagamento recorrente, só sem ligação.
alter table public.recurring_payments
  add column debt_id uuid,
  add foreign key (user_id, debt_id)
    references public.debts (user_id, id) on delete set null (debt_id);

-- Compra de um bem a partir de uma conta: transferência (txn_type
-- 'transfer') com account_id = conta de origem, sem to_account_id e com o
-- bem como destino. Apagar o bem mantém a transação (a app pergunta antes
-- se a quer apagar também).
alter table public.transactions
  add column to_asset_id uuid,
  add foreign key (user_id, to_asset_id)
    references public.assets (user_id, id) on delete set null (to_asset_id);

-- ─────────────────────────────────────────────────────────────────────────
-- Índices
-- ─────────────────────────────────────────────────────────────────────────
create index asset_value_history_user_idx on public.asset_value_history (user_id, asset_id, date);
create index debts_asset_idx on public.debts (user_id, asset_id);
create index recurring_payments_debt_idx on public.recurring_payments (user_id, debt_id);
create index transactions_to_asset_idx on public.transactions (user_id, to_asset_id);

-- ─────────────────────────────────────────────────────────────────────────
-- Row Level Security — igual às outras tabelas de um utilizador
-- ─────────────────────────────────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['assets', 'asset_value_history', 'debts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);

    execute format(
      'create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)',
      t || '_select_own', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)',
      t || '_insert_own', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
      t || '_update_own', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)',
      t || '_delete_own', t);
  end loop;
end
$$;
