-- ─────────────────────────────────────────────────────────────────────────
-- Caixa de revisão — fase 3: correção de movimentos já decididos.
--
-- Converte decisões erradas (carregamentos aceites como receita/despesa,
-- movimentos dos fundos ignorados ou aceites como receita/despesa,
-- transferências falsas) numa só operação, guardando o estado anterior para
-- "Desfazer". Corre com as permissões de quem chama (security invoker): o
-- RLS aplica-se como em qualquer outra escrita.
--
-- Segurança: só são apagadas transações criadas pela própria caixa de
-- revisão (review_accept grava a transação e a decisão na mesma operação,
-- por isso created_at = decided_at) e cujas decisões são todas de
-- movimentos desta correção. Uma transação registada à mão nunca é apagada:
-- fica só desligada.
-- ─────────────────────────────────────────────────────────────────────────

create table public.review_corrections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('topup', 'rule', 'false_transfer')),
  title text not null,
  bank_ids uuid[] not null,
  -- estado anterior: { "transactions": [linhas], "decisions": [linhas] }
  before_state jsonb not null,
  -- o que a correção criou: { "transaction_id": bigint|null, "decision_ids": [uuid] }
  after_state jsonb not null,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);

create index review_corrections_user_idx on public.review_corrections (user_id, created_at desc);

alter table public.review_corrections enable row level security;
revoke all on table public.review_corrections from anon;
grant select, insert, update, delete on table public.review_corrections to authenticated;
grant select, insert, update, delete on table public.review_corrections to service_role;
create policy review_corrections_select_own on public.review_corrections
  for select to authenticated using ((select auth.uid()) = user_id);
create policy review_corrections_insert_own on public.review_corrections
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy review_corrections_update_own on public.review_corrections
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy review_corrections_delete_own on public.review_corrections
  for delete to authenticated using ((select auth.uid()) = user_id);

-- p_items: [{ "kind": "topup|rule|false_transfer", "title": text,
--             "bank_ids": [uuid…]          -- decisões destes movimentos são substituídas
--             "delete_txn_ids": [bigint…]  -- transações a apagar (se criadas pela caixa)
--             "txn": { campos de transactions } | null   -- transferência a criar
--             "link_txn_id": bigint | null                 -- ou transferência existente
--             "link_bank_ids": [uuid…] }]  -- ficam ligados (kind 'transfer'); os
--                                            outros bank_ids voltam à caixa
-- Devolve [linhas de review_corrections criadas].
create or replace function public.review_correct(p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  item jsonb;
  v_bank_ids uuid[];
  v_link_ids uuid[];
  v_req_del bigint[];
  v_del bigint[];
  v_before_txns jsonb;
  v_before_decs jsonb;
  v_txn public.transactions;
  v_target bigint;
  v_created bigint;
  v_dec_ids uuid[];
  v_bid uuid;
  v_dec_id uuid;
  v_row public.review_corrections;
  out_rows jsonb := '[]'::jsonb;
begin
  for item in select value from jsonb_array_elements(p_items) loop
    select coalesce(array_agg(x::uuid), '{}') into v_bank_ids from jsonb_array_elements_text(item->'bank_ids') x;
    select coalesce(array_agg(x::uuid), '{}') into v_link_ids from jsonb_array_elements_text(item->'link_bank_ids') x;
    select coalesce(array_agg(x::bigint), '{}') into v_req_del from jsonb_array_elements_text(item->'delete_txn_ids') x;
    if array_length(v_bank_ids, 1) is null then continue; end if;
    if not (v_link_ids <@ v_bank_ids) then raise exception 'link_bank_ids_not_in_bank_ids'; end if;

    -- Só transações criadas pela caixa e só ligadas a movimentos desta correção.
    select coalesce(array_agg(t.id), '{}') into v_del
      from public.transactions t
     where t.id = any (v_req_del)
       and exists (select 1 from public.review_decisions d where d.transaction_id = t.id and d.decided_at = t.created_at)
       and not exists (select 1 from public.review_decisions d where d.transaction_id = t.id and not (d.bank_transaction_id = any (v_bank_ids)));

    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into v_before_txns
      from public.transactions t where t.id = any (v_del);
    select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) into v_before_decs
      from public.review_decisions d where d.bank_transaction_id = any (v_bank_ids);

    delete from public.review_decisions d where d.bank_transaction_id = any (v_bank_ids);
    delete from public.transactions t where t.id = any (v_del);

    v_created := null;
    v_target := nullif(item->>'link_txn_id', '')::bigint;
    if v_target is not null then
      if not exists (select 1 from public.transactions t where t.id = v_target and t.txn_type = 'transfer') then
        raise exception 'link_txn_not_found';
      end if;
    elsif item->'txn' is not null and jsonb_typeof(item->'txn') = 'object' then
      insert into public.transactions
        ("desc", cat, amt, date, currency, txn_type, account_id, account_amt, to_account_id, to_amt, recurring_id)
      select r."desc", r.cat, r.amt, r.date, r.currency, r.txn_type, r.account_id, r.account_amt, r.to_account_id, r.to_amt, r.recurring_id
        from jsonb_populate_record(null::public.transactions, item->'txn') r
      returning * into v_txn;
      v_created := v_txn.id;
      v_target := v_txn.id;
    end if;

    v_dec_ids := '{}';
    if v_target is not null then
      foreach v_bid in array v_link_ids loop
        insert into public.review_decisions (bank_transaction_id, status, kind, transaction_id, notes)
        values (v_bid, 'accepted', 'transfer', v_target, 'Corrigido')
        returning id into v_dec_id;
        v_dec_ids := v_dec_ids || v_dec_id;
      end loop;
    end if;

    insert into public.review_corrections (kind, title, bank_ids, before_state, after_state)
    values (
      item->>'kind', coalesce(item->>'title', 'Correção'), v_bank_ids,
      jsonb_build_object('transactions', v_before_txns, 'decisions', v_before_decs),
      jsonb_build_object('transaction_id', v_created, 'decision_ids', to_jsonb(v_dec_ids))
    )
    returning * into v_row;
    out_rows := out_rows || jsonb_build_array(to_jsonb(v_row));
  end loop;
  return out_rows;
end;
$$;

revoke all on function public.review_correct(jsonb) from public, anon;
grant execute on function public.review_correct(jsonb) to authenticated;

-- Desfazer uma correção: apaga o que ela criou e repõe as transações (com
-- os mesmos ids) e as decisões anteriores. Recusa ('conflict') se, entretanto,
-- já decidiste de novo algum destes movimentos.
create or replace function public.review_correction_undo(p_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  c public.review_corrections;
  v_created bigint;
  x jsonb;
begin
  select * into c from public.review_corrections where id = p_id and undone_at is null for update;
  if not found then raise exception 'not_found'; end if;

  delete from public.review_decisions d
   where d.id in (select (value #>> '{}')::uuid from jsonb_array_elements(c.after_state->'decision_ids'));
  v_created := nullif(c.after_state->>'transaction_id', '')::bigint;
  if v_created is not null then
    delete from public.transactions t where t.id = v_created;
  end if;

  if exists (select 1 from public.review_decisions d where d.bank_transaction_id = any (c.bank_ids)) then
    raise exception 'conflict';
  end if;

  for x in select value from jsonb_array_elements(c.before_state->'transactions') loop
    insert into public.transactions overriding system value
    select (jsonb_populate_record(null::public.transactions, x)).*;
  end loop;
  for x in select value from jsonb_array_elements(c.before_state->'decisions') loop
    insert into public.review_decisions
    select (jsonb_populate_record(null::public.review_decisions, x)).*;
  end loop;

  update public.review_corrections set undone_at = now() where id = p_id;
end;
$$;

revoke all on function public.review_correction_undo(uuid) from public, anon;
grant execute on function public.review_correction_undo(uuid) to authenticated;
