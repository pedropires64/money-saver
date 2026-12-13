-- ─────────────────────────────────────────────────────────────────────────
-- Open Banking — fase 3: caixa de revisão.
--
-- As decisões do utilizador sobre cada movimento do banco (visto, ignorado,
-- categoria, notas) ficam aqui, separadas dos factos (bank_transactions):
-- uma nova sincronização nunca as apaga. Um movimento só conta para o saldo,
-- as categorias e o orçamento quando é aceite, porque só aí passa a existir
-- (ou fica ligado a) uma linha em transactions.
-- ─────────────────────────────────────────────────────────────────────────

-- Alvo da foreign key composta abaixo (uma decisão só pode apontar para uma
-- transação do mesmo utilizador).
alter table public.transactions add constraint transactions_user_id_id_key unique (user_id, id);

create table public.review_decisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  bank_transaction_id uuid not null,
  status text not null check (status in ('accepted', 'ignored')),
  -- new: criou uma despesa/receita; matched: ligado a uma transação que já
  -- existia ("já registada"); transfer: um dos lados de uma transferência
  -- entre contas próprias; recurring: pagamento recorrente marcado como pago.
  kind text check (kind in ('new', 'matched', 'transfer', 'recurring')),
  -- transação criada ou ligada. Se for apagada, a decisão desaparece com
  -- ela e o movimento volta à caixa.
  transaction_id bigint,
  category text,
  notes text,
  decided_at timestamptz not null default now(),
  unique (user_id, bank_transaction_id),
  foreign key (user_id, bank_transaction_id)
    references public.bank_transactions (user_id, id) on delete cascade,
  foreign key (user_id, transaction_id)
    references public.transactions (user_id, id) on delete cascade,
  check (status = 'ignored' or transaction_id is not null)
);

create index review_decisions_txn_idx on public.review_decisions (user_id, transaction_id);

alter table public.review_decisions enable row level security;
revoke all on table public.review_decisions from anon;
grant select, insert, update, delete on table public.review_decisions to authenticated;
create policy review_decisions_select_own on public.review_decisions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy review_decisions_insert_own on public.review_decisions
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy review_decisions_update_own on public.review_decisions
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy review_decisions_delete_own on public.review_decisions
  for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on table public.review_decisions to service_role;

-- Aceitar um ou mais itens da caixa, cada um numa só operação: cria a
-- transação (se o item não estiver ligado a uma existente) e grava as
-- decisões dos movimentos do banco. Corre com as permissões de quem chama
-- (security invoker): o RLS aplica-se como em qualquer outra escrita.
-- Um item cujo movimento já tenha decisão é saltado — repetir o visto nunca
-- duplica a transação.
--
-- p_items: [{ "bank_ids": [uuid…], "kind": "...", "transaction_id": bigint|null,
--             "txn": { campos de transactions }|null, "category": text|null, "notes": text|null }]
-- Devolve { "transactions": [linhas criadas], "decisions": [linhas criadas] }.
create or replace function public.review_accept(p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  item jsonb;
  v_bank_ids uuid[];
  v_txn_id bigint;
  v_txn public.transactions;
  v_dec public.review_decisions;
  v_bid uuid;
  out_txns jsonb := '[]'::jsonb;
  out_decs jsonb := '[]'::jsonb;
begin
  for item in select value from jsonb_array_elements(p_items) loop
    select coalesce(array_agg(x::uuid), '{}') into v_bank_ids from jsonb_array_elements_text(item->'bank_ids') x;
    if array_length(v_bank_ids, 1) is null then continue; end if;
    if exists (select 1 from public.review_decisions d where d.bank_transaction_id = any (v_bank_ids)) then continue; end if;

    v_txn_id := nullif(item->>'transaction_id', '')::bigint;
    if v_txn_id is null then
      insert into public.transactions
        ("desc", cat, amt, date, currency, txn_type, account_id, account_amt, to_account_id, to_amt, recurring_id)
      select r."desc", r.cat, r.amt, r.date, r.currency, r.txn_type, r.account_id, r.account_amt, r.to_account_id, r.to_amt, r.recurring_id
        from jsonb_populate_record(null::public.transactions, item->'txn') r
      returning * into v_txn;
      v_txn_id := v_txn.id;
      out_txns := out_txns || jsonb_build_array(to_jsonb(v_txn));
    end if;

    foreach v_bid in array v_bank_ids loop
      insert into public.review_decisions (bank_transaction_id, status, kind, transaction_id, category, notes)
      values (v_bid, 'accepted', item->>'kind', v_txn_id, item->>'category', item->>'notes')
      returning * into v_dec;
      out_decs := out_decs || jsonb_build_array(to_jsonb(v_dec));
    end loop;
  end loop;
  return jsonb_build_object('transactions', out_txns, 'decisions', out_decs);
end;
$$;

revoke all on function public.review_accept(jsonb) from public, anon;
grant execute on function public.review_accept(jsonb) to authenticated;
