import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BankConfig } from './config'
import { EbTransaction, EnableBankingError, PsuHeaders, getBalances, getTransactionsPage } from './enableBanking'
import { normalizeTransactions } from './normalize'
import { incrementalDateFrom, vanishedPending } from './window'

// Recolha de uma conta do banco: saldos, depois transações (todas as
// páginas), guardando cada resposta bruta e gravando os factos sem nunca
// duplicar ((conta, identity_key) é único). Só escreve factos do banco.

const MAX_PAGES = 60
const UPSERT_CHUNK = 500
const DAY_MS = 86400000

export interface BankAccountRow {
  id: string
  user_id: string
  uid: string
  connection_id: string | null
  history_synced_at: string | null
}

export interface SyncResult {
  ok: boolean
  errorCode: string | null
  fetched: number
  created: number
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10)
}

// Prioridade dos tipos de saldo: fecho contabilístico, disponível, previsto.
const BALANCE_ORDER = ['CLBD', 'ITBD', 'ITAV', 'CLAV', 'XPCD', 'OPBD']

async function saveRaw(admin: SupabaseClient, acc: BankAccountRow, endpoint: string, params: Record<string, unknown>, body: unknown) {
  await admin.from('bank_raw_responses').insert({ user_id: acc.user_id, bank_account_id: acc.id, endpoint, params, body })
}

// complete = false quando a recolha parou no limite de páginas (pode faltar
// alguma coisa: nesse caso nada é apagado).
async function fetchAllTransactions(
  admin: SupabaseClient, cfg: BankConfig, acc: BankAccountRow, baseQuery: Record<string, string | undefined>, psu: PsuHeaders | null,
): Promise<{ txns: EbTransaction[]; complete: boolean }> {
  const all: EbTransaction[] = []
  const usedKeys = new Set<string>()
  let key: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    // Cada página repete todos os parâmetros, mais a continuation_key.
    const query = { ...baseQuery, continuation_key: key }
    const reply = await getTransactionsPage(cfg, acc.uid, query, psu)
    await saveRaw(admin, acc, 'transactions', query, reply)
    all.push(...(reply.transactions ?? []))
    const next = reply.continuation_key || undefined
    // Uma página pode vir vazia e ainda trazer chave; uma chave repetida
    // termina a recolha.
    if (!next || usedKeys.has(next)) return { txns: all, complete: true }
    usedKeys.add(next)
    key = next
  }
  return { txns: all, complete: false }
}

export async function syncBankAccount(
  admin: SupabaseClient, cfg: BankConfig, acc: BankAccountRow, kind: 'auto' | 'manual', psu: PsuHeaders | null,
): Promise<SyncResult> {
  const { data: run } = await admin.from('bank_sync_runs')
    .insert({ user_id: acc.user_id, bank_account_id: acc.id, kind }).select('id').single()

  let fetched = 0
  let created = 0
  try {
    // 1. Saldos
    const balances = await getBalances(cfg, acc.uid, psu)
    await saveRaw(admin, acc, 'balances', {}, balances)
    const list = balances.balances ?? []
    const rank = (t?: string) => { const i = BALANCE_ORDER.indexOf(t ?? ''); return i === -1 ? 99 : i }
    const best = [...list].sort((a, b) => rank(a.balance_type) - rank(b.balance_type))[0]

    // 2. Transações. Primeira vez: strategy=longest sem datas (o histórico
    // completo só está disponível na primeira hora do consentimento). Depois:
    // a partir de 7 dias antes da última transação conhecida (ver window.ts).
    const firstTime = !acc.history_synced_at
    let query: Record<string, string | undefined>
    if (firstTime) {
      query = { strategy: 'longest' }
    } else {
      const { data: last } = await admin.from('bank_transactions').select('booking_date')
        .eq('bank_account_id', acc.id).order('booking_date', { ascending: false }).limit(1).maybeSingle()
      query = { date_from: incrementalDateFrom((last?.booking_date as string | undefined) ?? null, new Date()), strategy: 'default' }
    }

    let fetchedAll: { txns: EbTransaction[]; complete: boolean }
    try {
      fetchedAll = await fetchAllTransactions(admin, cfg, acc, query, psu)
    } catch (e) {
      // O banco não aceita esse período: estreitar para os últimos 89 dias.
      if (!(e instanceof EnableBankingError) || !e.isWrongPeriod) throw e
      query = { date_from: isoDate(new Date(Date.now() - 89 * DAY_MS)), strategy: 'default' }
      fetchedAll = await fetchAllTransactions(admin, cfg, acc, query, psu)
    }

    const rows = normalizeTransactions(fetchedAll.txns)
    fetched = rows.length

    // Quantas são novas (só para as contagens da sincronização).
    const keys = rows.map(r => r.identity_key)
    const existing = new Set<string>()
    for (let i = 0; i < keys.length; i += UPSERT_CHUNK) {
      const { data } = await admin.from('bank_transactions').select('identity_key')
        .eq('bank_account_id', acc.id).in('identity_key', keys.slice(i, i + UPSERT_CHUNK))
      for (const r of data ?? []) existing.add(r.identity_key as string)
    }
    created = keys.filter(k => !existing.has(k)).length

    const now = new Date().toISOString()
    for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
      const chunk = rows.slice(i, i + UPSERT_CHUNK).map(r => ({ ...r, user_id: acc.user_id, bank_account_id: acc.id, updated_at: now }))
      const { error } = await admin.from('bank_transactions').upsert(chunk, { onConflict: 'bank_account_id,identity_key' })
      if (error) throw new Error('db_upsert_failed')
    }

    // Pendentes que o banco deixou de enviar na janela pedida: saem (as
    // decisões ligadas, se as houver, vão com eles).
    if (fetchedAll.complete) {
      const { data: pend } = await admin.from('bank_transactions').select('id, identity_key, booking_date')
        .eq('bank_account_id', acc.id).eq('status', 'PDNG')
      const gone = vanishedPending((pend ?? []) as Array<{ id: string; identity_key: string; booking_date: string }>, new Set(keys), query.date_from ?? null)
      if (gone.length > 0) {
        const { error } = await admin.from('bank_transactions').delete().in('id', gone)
        if (error) throw new Error('db_delete_failed')
      }
    }

    await admin.from('bank_accounts').update({
      last_synced_at: now,
      last_error_code: null,
      ...(firstTime ? { history_synced_at: now } : {}),
      ...(best ? {
        balance_amount: Number(best.balance_amount.amount),
        balance_currency: best.balance_amount.currency,
        balance_at: now,
      } : {}),
    }).eq('id', acc.id)

    if (run) await admin.from('bank_sync_runs').update({ status: 'ok', finished_at: now, fetched_count: fetched, new_count: created }).eq('id', run.id)
    return { ok: true, errorCode: null, fetched, created }
  } catch (e) {
    const code = e instanceof EnableBankingError ? (e.code ?? `HTTP_${e.status}`) : 'INTERNAL'
    // Nos logs só o estado e o código.
    console.warn(`[bank] sync error status=${e instanceof EnableBankingError ? e.status : 0} code=${code}`)
    await admin.from('bank_accounts').update({ last_error_code: code }).eq('id', acc.id)
    if (e instanceof EnableBankingError && e.isSessionOver && acc.connection_id) {
      await admin.from('bank_connections').update({
        status: e.code === 'EXPIRED_SESSION' ? 'expired' : 'revoked', last_error_code: code,
      }).eq('id', acc.connection_id)
    }
    if (run) await admin.from('bank_sync_runs').update({
      status: 'error', error_code: code, finished_at: new Date().toISOString(), fetched_count: fetched, new_count: created,
    }).eq('id', run.id)
    return { ok: false, errorCode: code, fetched, created }
  }
}
