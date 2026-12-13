-- ─────────────────────────────────────────────────────────────────────────
-- Open Banking (Enable Banking) — fase 1: ligações, contas do banco,
-- sincronizações, respostas brutas e transações do banco (factos).
--
-- Só a sincronização (servidor, secret key) escreve factos do banco. As
-- decisões do utilizador (visto, categoria, notas) vivem noutras tabelas
-- (fase 3), para uma nova sincronização nunca apagar o que foi decidido.
-- ─────────────────────────────────────────────────────────────────────────

-- Uma ligação = um consentimento num banco (sessão da Enable Banking).
create table public.bank_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  aspsp_name text not null,
  aspsp_country text not null,
  -- pending: à espera do banco; authorizing: callback a decorrer (trinco);
  -- active; expired/revoked: consentimento terminado (ligar de novo);
  -- replaced: substituída por uma ligação mais recente ao mesmo banco;
  -- error: a ligação falhou.
  status text not null default 'pending'
    check (status in ('pending', 'authorizing', 'active', 'expired', 'revoked', 'replaced', 'error')),
  -- fim do consentimento (o valor real devolvido pelo banco em POST /sessions)
  valid_until timestamptz,
  -- só o código de texto da Enable Banking (ex. EXPIRED_SESSION), nunca a mensagem
  last_error_code text,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  unique (user_id, id)
);

-- Segredos de cada ligação — só o servidor lhes acede (sem políticas).
create table public.bank_connection_secrets (
  connection_id uuid primary key references public.bank_connections (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- SHA-256 do state enviado ao banco (o state em si nunca é guardado)
  state_hash text unique,
  state_expires_at timestamptz,
  -- session_id cifrado (AES-256-GCM, chave em BANK_ENCRYPTION_KEY, ligado
  -- ao id da ligação)
  session_id_enc text
);

-- Contas devolvidas pelo banco. Numa nova ligação ao mesmo banco os uid
-- mudam: a conta é reencontrada pelo IBAN (ou pelo identification_hash) e
-- passa para a ligação nova, mantendo o histórico e a associação.
create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  connection_id uuid,
  uid text not null,
  iban text,
  identification_hash text,
  name text not null,
  currency text,
  -- conta da app associada (null = por associar)
  account_id uuid,
  -- saldo indicado pelo banco na última sincronização
  balance_amount numeric(14, 2),
  balance_currency text,
  balance_at timestamptz,
  -- primeira sincronização completa (strategy=longest) já feita
  history_synced_at timestamptz,
  last_synced_at timestamptz,
  last_error_code text,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, connection_id)
    references public.bank_connections (user_id, id) on delete set null (connection_id),
  foreign key (user_id, account_id)
    references public.accounts (user_id, id) on delete set null (account_id)
);

-- Na Revolut várias moedas podem partilhar o mesmo IBAN: a conta é (IBAN, moeda).
create unique index bank_accounts_user_iban_idx on public.bank_accounts (user_id, iban, currency) where iban is not null;

-- Cada sincronização de uma conta — serve para respeitar o limite de
-- sincronizações automáticas por dia (as manuais levam os cabeçalhos PSU e
-- não contam para o limite do banco).
create table public.bank_sync_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  bank_account_id uuid not null,
  kind text not null check (kind in ('auto', 'manual')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'ok', 'error')),
  error_code text,
  fetched_count integer not null default 0,
  new_count integer not null default 0,
  foreign key (user_id, bank_account_id)
    references public.bank_accounts (user_id, id) on delete cascade
);

create index bank_sync_runs_account_idx on public.bank_sync_runs (bank_account_id, started_at desc);

-- Respostas brutas do banco, só de acréscimo (para corrigir a normalização
-- sem voltar a pedir). Nunca contêm o session_id. Só o servidor lhes acede.
create table public.bank_raw_responses (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  bank_account_id uuid references public.bank_accounts (id) on delete set null,
  endpoint text not null,
  params jsonb,
  fetched_at timestamptz not null default now(),
  body jsonb
);

-- Transações do banco (factos). Identidade: (conta do banco, identity_key),
-- em que identity_key = 'ref:' + entry_reference quando o banco o envia, ou
-- 'fp:' + impressão digital dos factos + índice de ocorrência.
create table public.bank_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  bank_account_id uuid not null,
  identity_key text not null,
  entry_reference text,
  booking_date date not null,
  value_date date,
  -- com sinal: negativo = saída (DBIT), positivo = entrada (CRDT)
  amount numeric(14, 2) not null,
  currency text not null,
  counterparty text,
  description text,
  bank_code text,
  status text,
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (bank_account_id, identity_key),
  foreign key (user_id, bank_account_id)
    references public.bank_accounts (user_id, id) on delete cascade
);

create index bank_transactions_user_date_idx on public.bank_transactions (user_id, booking_date desc);

-- ─────────────────────────────────────────────────────────────────────────
-- Row Level Security
-- ─────────────────────────────────────────────────────────────────────────

-- Tabelas do utilizador com as 4 políticas, como no resto do schema.
do $$
declare
  t text;
begin
  foreach t in array array['bank_connections', 'bank_accounts', 'bank_sync_runs'] loop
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

-- Factos do banco: o browser só lê; só a sincronização (servidor) escreve.
alter table public.bank_transactions enable row level security;
revoke all on table public.bank_transactions from anon, authenticated;
grant select on table public.bank_transactions to authenticated;
create policy bank_transactions_select_own on public.bank_transactions
  for select to authenticated using ((select auth.uid()) = user_id);

-- Segredos e respostas brutas: sem acesso nenhum pelo browser (RLS ligado
-- e sem políticas); só a secret key do servidor.
alter table public.bank_connection_secrets enable row level security;
revoke all on table public.bank_connection_secrets from anon, authenticated;
alter table public.bank_raw_responses enable row level security;
revoke all on table public.bank_raw_responses from anon, authenticated;

grant select, insert, update, delete on table
  public.bank_connections, public.bank_connection_secrets, public.bank_accounts,
  public.bank_sync_runs, public.bank_raw_responses, public.bank_transactions
  to service_role;
