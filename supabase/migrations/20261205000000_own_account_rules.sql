-- ─────────────────────────────────────────────────────────────────────────
-- Caixa de revisão — fase 2: contas próprias não ligadas.
--
-- Uma regra diz: "quando a contraparte ou a descrição de um movimento do
-- banco contém <pattern> → é uma transferência de/para <account_id>" (uma
-- conta manual da app, ex. Revolut RPA para os fundos monetários flexíveis,
-- que não vêm pela Enable Banking). bank_account_id restringe a regra a uma
-- conta do banco (null = todas). A comparação (sem maiúsculas, acentos nem
-- espaços a mais) é feita na app (src/lib/bankRules.ts).
-- ─────────────────────────────────────────────────────────────────────────

create table public.bank_own_account_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pattern text not null check (char_length(btrim(pattern)) between 3 and 120),
  account_id uuid not null,
  bank_account_id uuid,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, account_id)
    references public.accounts (user_id, id) on delete cascade,
  foreign key (user_id, bank_account_id)
    references public.bank_accounts (user_id, id) on delete cascade
);

create index bank_own_account_rules_user_idx on public.bank_own_account_rules (user_id);

alter table public.bank_own_account_rules enable row level security;
revoke all on table public.bank_own_account_rules from anon;
grant select, insert, update, delete on table public.bank_own_account_rules to authenticated;
grant select, insert, update, delete on table public.bank_own_account_rules to service_role;
create policy bank_own_account_rules_select_own on public.bank_own_account_rules
  for select to authenticated using ((select auth.uid()) = user_id);
create policy bank_own_account_rules_insert_own on public.bank_own_account_rules
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy bank_own_account_rules_update_own on public.bank_own_account_rules
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy bank_own_account_rules_delete_own on public.bank_own_account_rules
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Regras iniciais (padrões da auditoria), para quem tiver as contas manuais
-- "Revolut RPA" / "Revolut Robo": só nos movimentos da conta do banco
-- associada a "Revolut EUR" (ou em todas, se não houver).
insert into public.bank_own_account_rules (user_id, pattern, account_id, bank_account_id)
select a.user_id, v.pattern, a.id,
  (select b.id
     from public.bank_accounts b
     join public.accounts r on r.user_id = b.user_id and r.id = b.account_id
    where b.user_id = a.user_id and r.name = 'Revolut EUR' and b.currency = 'EUR'
    order by b.created_at
    limit 1)
from (values
  ('Revolut RPA', 'Fundos Monetários Flexíveis'),
  ('Revolut Robo', 'Robo portfolio')
) as v (account_name, pattern)
join public.accounts a on a.name = v.account_name;

-- Nome do titular: várias formas, uma por linha (ex. o nome completo e a
-- forma abreviada que a Caixa usa).
alter table public.app_settings drop constraint if exists app_settings_holder_name_check;
alter table public.app_settings
  add constraint app_settings_holder_name_check check (holder_name is null or char_length(holder_name) <= 1000);
