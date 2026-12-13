import { getSupabase, isSupabaseConfigured } from './supabase/client'
import { Transaction, Account, BudgetMap, RecurringPayment, Position, PositionValueRecord, AppSettings, Asset, AssetValueRecord, Debt, BankAccountLink, BankTxn, ReviewDecision } from './types'
import type { AcceptPayload } from './review'
import type { OwnAccountRule } from './bankRules'
import type { Correction, CorrectionKind } from './corrections'
import { DEMO_ACCOUNTS, DEMO_TRANSACTIONS, DEMO_BUDGET, DEMO_RECURRING, DEMO_POSITIONS, DEMO_POSITION_HISTORY, DEMO_ASSETS, DEMO_ASSET_HISTORY, DEMO_DEBTS, DEMO_BANK_ACCOUNTS, DEMO_BANK_TXNS } from './demo-data'
import { getDemoOverride, loadLocalSettings, saveLocalSettings, DEFAULT_SETTINGS } from './settings'
import { DEFAULT_TRACKED_INDICES, TrackedIndex } from './marketData'
import { DEF_BUD } from './constants'

// Modo demo — os dados de demonstração vivem só em memória e nenhuma função
// abaixo toca no Supabase (o cliente nem chega a ser criado). Regras, por
// ordem:
// • sem Supabase configurado (.env.local sem URL/chave) → sempre demo;
// • NEXT_PUBLIC_DEMO=0 → nunca demo, e o toggle em Definições é ignorado
//   (e escondido, ver canToggleDemoMode) — é o que se usa em produção;
// • senão manda o toggle em Definições (localStorage), se estiver definido;
// • senão NEXT_PUBLIC_DEMO=1 → demo; omitido → demo só em `npm run dev`.
export function isDemoMode(): boolean {
  if (!isSupabaseConfigured()) return true
  const flag = process.env.NEXT_PUBLIC_DEMO
  if (flag === '0') return false
  const override = getDemoOverride()
  if (override !== null) return override
  if (flag === '1') return true
  return process.env.NODE_ENV === 'development'
}

// O toggle "Modo demo" só faz sentido quando pode mudar alguma coisa: com
// NEXT_PUBLIC_DEMO=0 está sempre desligado, sem Supabase está sempre ligado.
export function canToggleDemoMode(): boolean {
  return isSupabaseConfigured() && process.env.NEXT_PUBLIC_DEMO !== '0'
}

// ─── Conversão app (camelCase) ↔ BD (snake_case) ─────────────────────────
// Um mapa por tabela: campo do tipo TypeScript → coluna. Só os campos
// presentes (≠ undefined) são enviados, por isso serve tanto para inserts
// como para patches parciais. O user_id nunca é enviado — a BD preenche-o
// com auth.uid() e o RLS confirma-o.

type Row = Record<string, unknown>
type FieldMap<T> = { [K in keyof T]-?: string }

function toRow<T>(obj: Partial<T>, map: FieldMap<T>): Row {
  const row: Row = {}
  for (const key of Object.keys(obj) as Array<keyof T>) {
    const value = obj[key]
    if (value !== undefined && key in map) row[map[key]] = value
  }
  return row
}

function fromRow<T>(row: Row, map: FieldMap<T>): T {
  const obj: Partial<Record<keyof T, unknown>> = {}
  for (const key of Object.keys(map) as Array<keyof T>) obj[key] = row[map[key]]
  return obj as T
}

const TXN_FIELDS: FieldMap<Transaction> = {
  id: 'id', desc: 'desc', cat: 'cat', amt: 'amt', date: 'date', currency: 'currency',
  recurringId: 'recurring_id', accountId: 'account_id', txnType: 'txn_type', accountAmt: 'account_amt',
  toAccountId: 'to_account_id', toAmt: 'to_amt', toPositionId: 'to_position_id', toAssetId: 'to_asset_id',
}

const ACCOUNT_FIELDS: FieldMap<Account> = {
  id: 'id', name: 'name', startingBalance: 'starting_balance', startDate: 'start_date',
  type: 'type', currency: 'currency', emoji: 'emoji',
}

const RECURRING_FIELDS: FieldMap<RecurringPayment> = {
  id: 'id', name: 'name', amt: 'amt', currency: 'currency', cat: 'cat', frequency: 'frequency',
  day: 'day', month: 'month', icon: 'icon', color: 'color', active: 'active', defaultAccountId: 'default_account_id', debtId: 'debt_id',
}

const POSITION_FIELDS: FieldMap<Position> = {
  id: 'id', accountId: 'account_id', name: 'name', type: 'type', ticker: 'ticker', marketSymbol: 'market_symbol',
  quoteCurrency: 'quote_currency', currency: 'currency', units: 'units', currentValue: 'current_value',
  valueSource: 'value_source', lastUpdated: 'last_updated',
}

const HISTORY_FIELDS: FieldMap<PositionValueRecord> = {
  id: 'id', positionId: 'position_id', date: 'date', value: 'value', source: 'source',
}

const ASSET_FIELDS: FieldMap<Asset> = {
  id: 'id', name: 'name', type: 'type', currency: 'currency', purchaseValue: 'purchase_value',
  purchaseDate: 'purchase_date', currentValue: 'current_value', lastUpdated: 'last_updated', notes: 'notes',
}

const ASSET_HISTORY_FIELDS: FieldMap<AssetValueRecord> = {
  id: 'id', assetId: 'asset_id', date: 'date', value: 'value',
}

const DEBT_FIELDS: FieldMap<Debt> = {
  id: 'id', name: 'name', type: 'type', currency: 'currency', startingAmount: 'starting_amount',
  startDate: 'start_date', monthlyPayment: 'monthly_payment', annualRate: 'annual_rate', assetId: 'asset_id',
}

const SETTINGS_FIELDS: FieldMap<AppSettings> = {
  displayCurrency: 'display_currency', budgetCurrency: 'budget_currency',
  manualRate: 'manual_rate', overallBudget: 'overall_budget',
}

// O PostgREST devolve `numeric` como número, mas convém não depender disso
// para valores em dinheiro (somas com strings concatenariam em vez de somar).
function num(v: unknown): number {
  return typeof v === 'number' ? v : Number(v)
}
function numOrNull(v: unknown): number | null {
  return v === null || v === undefined ? null : num(v)
}

function txnFromRow(row: Row): Transaction {
  const t = fromRow(row, TXN_FIELDS)
  return { ...t, id: num(t.id), amt: num(t.amt), accountAmt: numOrNull(t.accountAmt), toAmt: numOrNull(t.toAmt) }
}
function accountFromRow(row: Row): Account {
  const a = fromRow(row, ACCOUNT_FIELDS)
  return { ...a, startingBalance: num(a.startingBalance), emoji: a.emoji ?? undefined }
}
function recurringFromRow(row: Row): RecurringPayment {
  const p = fromRow(row, RECURRING_FIELDS)
  return { ...p, amt: num(p.amt) }
}
function positionFromRow(row: Row): Position {
  const p = fromRow(row, POSITION_FIELDS)
  return { ...p, units: numOrNull(p.units), currentValue: num(p.currentValue) }
}
function historyFromRow(row: Row): PositionValueRecord {
  const h = fromRow(row, HISTORY_FIELDS)
  return { ...h, value: num(h.value) }
}

function assetFromRow(row: Row): Asset {
  const a = fromRow(row, ASSET_FIELDS)
  return { ...a, purchaseValue: num(a.purchaseValue), currentValue: num(a.currentValue) }
}
function assetHistoryFromRow(row: Row): AssetValueRecord {
  const h = fromRow(row, ASSET_HISTORY_FIELDS)
  return { ...h, value: num(h.value) }
}
function debtFromRow(row: Row): Debt {
  const d = fromRow(row, DEBT_FIELDS)
  return { ...d, startingAmount: num(d.startingAmount), monthlyPayment: numOrNull(d.monthlyPayment), annualRate: numOrNull(d.annualRate) }
}

// O PostgREST devolve no máximo 1000 linhas por pedido (limite do projeto) —
// lê-se por páginas até vir uma página incompleta, para nunca cortar
// transações em silêncio.
const PAGE_SIZE = 1000

async function selectAll(table: string, orderBy: string, ascending: boolean): Promise<Row[]> {
  const rows: Row[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await getSupabase()
      .from(table)
      .select('*')
      .order(orderBy, { ascending })
      .order('id', { ascending })
      .range(from, from + PAGE_SIZE - 1)
    if (error) throw error
    rows.push(...((data || []) as Row[]))
    if (!data || data.length < PAGE_SIZE) return rows
  }
}

// ─── Demo (em memória) ────────────────────────────────────────────────────

let demoTxns: Transaction[] | null = null
let demoAccs: Account[] | null = null
let demoBud: BudgetMap | null = null
let demoRecurring: RecurringPayment[] | null = null
let demoPositions: Position[] | null = null
let demoPositionHistory: PositionValueRecord[] | null = null
let demoAssets: Asset[] | null = null
let demoAssetHistory: AssetValueRecord[] | null = null
let demoDebts: Debt[] | null = null
let demoNextId = 1
let demoNextAccId = 1
let demoNextRecId = 1
let demoNextPositionId = 1
let demoNextHistoryId = 1
let demoNextAssetId = 1
let demoNextAssetHistoryId = 1
let demoNextDebtId = 1

function ensureDemoSeeded() {
  if (demoTxns === null) {
    demoTxns = DEMO_TRANSACTIONS.map((t, i) => ({ ...t, id: i + 1 }))
    demoNextId = demoTxns.length + 1
  }
  if (demoAccs === null) demoAccs = DEMO_ACCOUNTS.map(a => ({ ...a }))
  if (demoBud === null) demoBud = { ...DEMO_BUDGET }
  if (demoRecurring === null) {
    demoRecurring = DEMO_RECURRING.map((p, i) => ({ ...p, id: `demo-rec-${i + 1}` }))
    demoNextRecId = demoRecurring.length + 1
  }
  if (demoPositions === null) {
    demoPositions = DEMO_POSITIONS.map((p, i) => ({ ...p, id: `demo-pos-${i + 1}` }))
    demoNextPositionId = demoPositions.length + 1
  }
  if (demoPositionHistory === null) {
    demoPositionHistory = DEMO_POSITION_HISTORY.map((h, i) => ({ ...h, id: `demo-hist-${i + 1}` }))
    demoNextHistoryId = demoPositionHistory.length + 1
  }
  if (demoAssets === null) {
    demoAssets = DEMO_ASSETS.map((a, i) => ({ ...a, id: `demo-asset-${i + 1}` }))
    demoNextAssetId = demoAssets.length + 1
  }
  if (demoAssetHistory === null) {
    demoAssetHistory = DEMO_ASSET_HISTORY.map((h, i) => ({ ...h, id: `demo-ahist-${i + 1}` }))
    demoNextAssetHistoryId = demoAssetHistory.length + 1
  }
  if (demoDebts === null) {
    demoDebts = DEMO_DEBTS.map((d, i) => ({ ...d, id: `demo-debt-${i + 1}` }))
    demoNextDebtId = demoDebts.length + 1
  }
}

// ─── Transações ───────────────────────────────────────────────────────────

export async function loadTransactions(): Promise<Transaction[]> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    return [...(demoTxns as Transaction[])].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  }
  const rows = await selectAll('transactions', 'date', false)
  return rows.map(txnFromRow)
}

export async function addTransaction(t: Omit<Transaction, 'id'>): Promise<Transaction> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    const added: Transaction = { ...t, id: demoNextId++ }
    demoTxns = [...(demoTxns as Transaction[]), added]
    return added
  }
  const { data, error } = await getSupabase()
    .from('transactions')
    .insert(toRow<Transaction>(t, TXN_FIELDS))
    .select()
    .single()
  if (error) throw error
  return txnFromRow(data as Row)
}

export async function updateTransaction(id: number, patch: Partial<Omit<Transaction, 'id'>>): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoTxns = (demoTxns as Transaction[]).map(t => t.id === id ? { ...t, ...patch } : t)
    return
  }
  const { error } = await getSupabase().from('transactions').update(toRow<Transaction>(patch, TXN_FIELDS)).eq('id', id)
  if (error) throw error
}

export async function deleteTransaction(id: number): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoTxns = (demoTxns as Transaction[]).filter(t => t.id !== id)
    // Igual ao "on delete cascade" de review_decisions: o movimento do banco
    // ligado a esta transação volta à caixa de revisão.
    demoDecisions = demoDecisions.filter(d => d.transactionId !== id)
    return
  }
  const { error } = await getSupabase().from('transactions').delete().eq('id', id)
  if (error) throw error
}

// ─── Contas ───────────────────────────────────────────────────────────────

export async function loadAccounts(): Promise<Account[]> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    return [...(demoAccs as Account[])]
  }
  const { data, error } = await getSupabase().from('accounts').select('*').order('created_at')
  if (error) throw error
  return ((data || []) as Row[]).map(accountFromRow)
}

export async function updateAccount(id: string, patch: Partial<Pick<Account, 'startingBalance' | 'startDate' | 'currency' | 'name' | 'type'>>): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoAccs = (demoAccs as Account[]).map(a => a.id === id ? { ...a, ...patch } : a)
    return
  }
  const { error } = await getSupabase().from('accounts').update(toRow<Account>(patch, ACCOUNT_FIELDS)).eq('id', id)
  if (error) throw error
}

export async function addAccount(acc: Omit<Account, 'id'>): Promise<Account> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    const added: Account = { ...acc, id: `demo-acc-${demoNextAccId++}` }
    demoAccs = [...(demoAccs as Account[]), added]
    return added
  }
  const { data, error } = await getSupabase()
    .from('accounts')
    .insert(toRow<Account>(acc, ACCOUNT_FIELDS))
    .select()
    .single()
  if (error) throw error
  return accountFromRow(data as Row)
}

export async function deleteAccount(id: string): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoAccs = (demoAccs as Account[]).filter(a => a.id !== id)
    // Mesmo comportamento do "on delete set null" do schema real — a
    // transação nunca é apagada, só deixa de apontar para a conta.
    demoTxns = (demoTxns as Transaction[]).map(t => ({
      ...t,
      accountId: t.accountId === id ? null : t.accountId,
      toAccountId: t.toAccountId === id ? null : t.toAccountId,
    }))
    // As posições são "donas" de uma conta de investimento — apagar a conta
    // apaga as posições (e o histórico delas), ao contrário das transações.
    const removedPositionIds = (demoPositions as Position[]).filter(p => p.accountId === id).map(p => p.id)
    demoPositions = (demoPositions as Position[]).filter(p => p.accountId !== id)
    demoPositionHistory = (demoPositionHistory as PositionValueRecord[]).filter(h => !removedPositionIds.includes(h.positionId))
    return
  }
  const { error } = await getSupabase().from('accounts').delete().eq('id', id)
  if (error) throw error
}

// ─── Orçamentos ───────────────────────────────────────────────────────────

export async function loadBudgets(): Promise<BudgetMap> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    return { ...(demoBud as BudgetMap) }
  }
  const { data, error } = await getSupabase().from('budgets').select('cat, amount')
  if (error) throw error
  const rows = (data || []) as Array<{ cat: string; amount: unknown }>
  return Object.fromEntries(rows.map(r => [r.cat, num(r.amount)]))
}

export async function updateBudget(cat: string, amount: number): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoBud = { ...(demoBud as BudgetMap), [cat]: amount }
    return
  }
  // user_id vem do default auth.uid() — o conflito (user_id, cat) é
  // detetado já com esse valor preenchido.
  const { error } = await getSupabase().from('budgets').upsert({ cat, amount }, { onConflict: 'user_id,cat' })
  if (error) throw error
}

// ─── Pagamentos recorrentes ───────────────────────────────────────────────

export async function loadRecurringPayments(): Promise<RecurringPayment[]> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    return [...(demoRecurring as RecurringPayment[])]
  }
  const { data, error } = await getSupabase().from('recurring_payments').select('*').order('created_at')
  if (error) throw error
  return ((data || []) as Row[]).map(recurringFromRow)
}

export async function addRecurringPayment(p: Omit<RecurringPayment, 'id'>): Promise<RecurringPayment> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    const added: RecurringPayment = { ...p, id: `demo-rec-${demoNextRecId++}` }
    demoRecurring = [...(demoRecurring as RecurringPayment[]), added]
    return added
  }
  const { data, error } = await getSupabase()
    .from('recurring_payments')
    .insert(toRow<RecurringPayment>(p, RECURRING_FIELDS))
    .select()
    .single()
  if (error) throw error
  return recurringFromRow(data as Row)
}

export async function updateRecurringPayment(id: string, patch: Partial<Omit<RecurringPayment, 'id'>>): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoRecurring = (demoRecurring as RecurringPayment[]).map(p => p.id === id ? { ...p, ...patch } : p)
    return
  }
  const { error } = await getSupabase()
    .from('recurring_payments')
    .update(toRow<RecurringPayment>(patch, RECURRING_FIELDS))
    .eq('id', id)
  if (error) throw error
}

export async function deleteRecurringPayment(id: string): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoRecurring = (demoRecurring as RecurringPayment[]).filter(p => p.id !== id)
    return
  }
  const { error } = await getSupabase().from('recurring_payments').delete().eq('id', id)
  if (error) throw error
}

// ─── Posições ─────────────────────────────────────────────────────────────

export async function loadPositions(): Promise<Position[]> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    return [...(demoPositions as Position[])]
  }
  const { data, error } = await getSupabase().from('positions').select('*').order('created_at')
  if (error) throw error
  return ((data || []) as Row[]).map(positionFromRow)
}

export async function addPosition(p: Omit<Position, 'id'>): Promise<Position> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    const added: Position = { ...p, id: `demo-pos-${demoNextPositionId++}` }
    demoPositions = [...(demoPositions as Position[]), added]
    return added
  }
  const { data, error } = await getSupabase()
    .from('positions')
    .insert(toRow<Position>(p, POSITION_FIELDS))
    .select()
    .single()
  if (error) throw error
  return positionFromRow(data as Row)
}

export async function updatePosition(id: string, patch: Partial<Omit<Position, 'id'>>): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoPositions = (demoPositions as Position[]).map(p => p.id === id ? { ...p, ...patch } : p)
    return
  }
  const { error } = await getSupabase().from('positions').update(toRow<Position>(patch, POSITION_FIELDS)).eq('id', id)
  if (error) throw error
}

export async function deletePosition(id: string): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoPositions = (demoPositions as Position[]).filter(p => p.id !== id)
    demoPositionHistory = (demoPositionHistory as PositionValueRecord[]).filter(h => h.positionId !== id)
    return
  }
  const { error } = await getSupabase().from('positions').delete().eq('id', id)
  if (error) throw error
}

export async function loadPositionHistory(): Promise<PositionValueRecord[]> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    return [...(demoPositionHistory as PositionValueRecord[])]
  }
  const rows = await selectAll('position_value_history', 'date', true)
  return rows.map(historyFromRow)
}

// Um registo por posição e por dia: uma segunda atualização no mesmo dia
// substitui a primeira (mesmo id) — quem chama deve substituir, não somar,
// um registo com o id devolvido que já tenha em memória.
export async function addPositionValueRecord(r: Omit<PositionValueRecord, 'id'>): Promise<PositionValueRecord> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    const history = demoPositionHistory as PositionValueRecord[]
    const existing = history.find(h => h.positionId === r.positionId && h.date === r.date)
    const saved: PositionValueRecord = { ...r, id: existing?.id ?? `demo-hist-${demoNextHistoryId++}` }
    demoPositionHistory = [...history.filter(h => h.id !== saved.id), saved]
    return saved
  }
  const { data, error } = await getSupabase()
    .from('position_value_history')
    .upsert(toRow<PositionValueRecord>(r, HISTORY_FIELDS), { onConflict: 'position_id,date' })
    .select()
    .single()
  if (error) throw error
  return historyFromRow(data as Row)
}

// ─── Bens ─────────────────────────────────────────────────────────────────

export async function loadAssets(): Promise<Asset[]> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    return [...(demoAssets as Asset[])]
  }
  const { data, error } = await getSupabase().from('assets').select('*').order('created_at')
  if (error) throw error
  return ((data || []) as Row[]).map(assetFromRow)
}

export async function addAsset(a: Omit<Asset, 'id'>): Promise<Asset> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    const added: Asset = { ...a, id: `demo-asset-${demoNextAssetId++}` }
    demoAssets = [...(demoAssets as Asset[]), added]
    return added
  }
  const { data, error } = await getSupabase()
    .from('assets')
    .insert(toRow<Asset>(a, ASSET_FIELDS))
    .select()
    .single()
  if (error) throw error
  return assetFromRow(data as Row)
}

export async function updateAsset(id: string, patch: Partial<Omit<Asset, 'id'>>): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoAssets = (demoAssets as Asset[]).map(a => a.id === id ? { ...a, ...patch } : a)
    return
  }
  const { error } = await getSupabase().from('assets').update(toRow<Asset>(patch, ASSET_FIELDS)).eq('id', id)
  if (error) throw error
}

// Apaga o bem e o histórico dele (on delete cascade). A transação de compra
// e a dívida associada mantêm-se, só sem ligação (on delete set null) —
// apagar também a transação é uma decisão de quem chama.
export async function deleteAsset(id: string): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoAssets = (demoAssets as Asset[]).filter(a => a.id !== id)
    demoAssetHistory = (demoAssetHistory as AssetValueRecord[]).filter(h => h.assetId !== id)
    demoTxns = (demoTxns as Transaction[]).map(t => t.toAssetId === id ? { ...t, toAssetId: null } : t)
    demoDebts = (demoDebts as Debt[]).map(d => d.assetId === id ? { ...d, assetId: null } : d)
    return
  }
  const { error } = await getSupabase().from('assets').delete().eq('id', id)
  if (error) throw error
}

export async function loadAssetHistory(): Promise<AssetValueRecord[]> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    return [...(demoAssetHistory as AssetValueRecord[])]
  }
  const rows = await selectAll('asset_value_history', 'date', true)
  return rows.map(assetHistoryFromRow)
}

// Um registo por bem e por dia — mesma regra de addPositionValueRecord:
// quem chama substitui (pelo id devolvido), não soma.
export async function addAssetValueRecord(r: Omit<AssetValueRecord, 'id'>): Promise<AssetValueRecord> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    const history = demoAssetHistory as AssetValueRecord[]
    const existing = history.find(h => h.assetId === r.assetId && h.date === r.date)
    const saved: AssetValueRecord = { ...r, id: existing?.id ?? `demo-ahist-${demoNextAssetHistoryId++}` }
    demoAssetHistory = [...history.filter(h => h.id !== saved.id), saved]
    return saved
  }
  const { data, error } = await getSupabase()
    .from('asset_value_history')
    .upsert(toRow<AssetValueRecord>(r, ASSET_HISTORY_FIELDS), { onConflict: 'asset_id,date' })
    .select()
    .single()
  if (error) throw error
  return assetHistoryFromRow(data as Row)
}

// ─── Dívidas ──────────────────────────────────────────────────────────────

export async function loadDebts(): Promise<Debt[]> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    return [...(demoDebts as Debt[])]
  }
  const { data, error } = await getSupabase().from('debts').select('*').order('created_at')
  if (error) throw error
  return ((data || []) as Row[]).map(debtFromRow)
}

export async function addDebt(d: Omit<Debt, 'id'>): Promise<Debt> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    const added: Debt = { ...d, id: `demo-debt-${demoNextDebtId++}` }
    demoDebts = [...(demoDebts as Debt[]), added]
    return added
  }
  const { data, error } = await getSupabase()
    .from('debts')
    .insert(toRow<Debt>(d, DEBT_FIELDS))
    .select()
    .single()
  if (error) throw error
  return debtFromRow(data as Row)
}

export async function updateDebt(id: string, patch: Partial<Omit<Debt, 'id'>>): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoDebts = (demoDebts as Debt[]).map(d => d.id === id ? { ...d, ...patch } : d)
    return
  }
  const { error } = await getSupabase().from('debts').update(toRow<Debt>(patch, DEBT_FIELDS)).eq('id', id)
  if (error) throw error
}

// O pagamento recorrente da prestação mantém-se, só sem ligação à dívida
// (on delete set null).
export async function deleteDebt(id: string): Promise<void> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    demoDebts = (demoDebts as Debt[]).filter(d => d.id !== id)
    demoRecurring = (demoRecurring as RecurringPayment[]).map(p => p.debtId === id ? { ...p, debtId: null } : p)
    return
  }
  const { error } = await getSupabase().from('debts').delete().eq('id', id)
  if (error) throw error
}

// ─── Definições (sincronizadas entre aparelhos) ───────────────────────────

// null = o utilizador ainda não tem linha em app_settings (conta nova, antes
// do ecrã de boas-vindas). Em demo vêm do localStorage, como antes.
export async function loadSettings(): Promise<AppSettings | null> {
  if (isDemoMode()) return loadLocalSettings()
  const { data, error } = await getSupabase().from('app_settings').select('*').maybeSingle()
  if (error) throw error
  if (!data) return null
  const s = fromRow(data as Row, SETTINGS_FIELDS)
  return {
    displayCurrency: s.displayCurrency ?? DEFAULT_SETTINGS.displayCurrency,
    budgetCurrency: s.budgetCurrency ?? DEFAULT_SETTINGS.budgetCurrency,
    manualRate: numOrNull(s.manualRate),
    overallBudget: numOrNull(s.overallBudget),
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  if (isDemoMode()) {
    saveLocalSettings(settings)
    return
  }
  const { error } = await getSupabase()
    .from('app_settings')
    .upsert(toRow<AppSettings>(settings, SETTINGS_FIELDS), { onConflict: 'user_id' })
  if (error) throw error
}

// ─── Índices de mercado seguidos ──────────────────────────────────────────

// Sem linhas (conta nova) → os índices por omissão, sem os gravar.
export async function loadTrackedIndices(): Promise<TrackedIndex[]> {
  if (isDemoMode()) return [...DEFAULT_TRACKED_INDICES]
  const { data, error } = await getSupabase().from('tracked_indices').select('symbol, label').order('order')
  if (error) throw error
  const rows = (data || []) as TrackedIndex[]
  return rows.length > 0 ? rows : [...DEFAULT_TRACKED_INDICES]
}

// ─── Primeiro uso (ecrã de boas-vindas) ───────────────────────────────────

// Conta nova = sem linha em app_settings (ver loadSettings). Cria, para este
// utilizador: as contas indicadas, os orçamentos por categoria por omissão
// (DEF_BUD — as categorias em si são constantes no código), os índices de
// mercado por omissão e, por último, a linha de definições, que marca o fim
// do primeiro uso. Tudo com upsert: se falhar a meio, repetir não duplica
// nada (as contas são únicas por nome+moeda) e o ecrã volta a aparecer até
// a última escrita passar.
export async function completeOnboarding(accounts: Array<Omit<Account, 'id'>>): Promise<void> {
  if (isDemoMode()) return
  const supabase = getSupabase()

  const { error: accError } = await supabase
    .from('accounts')
    .upsert(accounts.map(a => toRow<Account>(a, ACCOUNT_FIELDS)), { onConflict: 'user_id,name,currency' })
  if (accError) throw accError

  const { error: budError } = await supabase
    .from('budgets')
    .upsert(Object.entries(DEF_BUD).map(([cat, amount]) => ({ cat, amount })), { onConflict: 'user_id,cat', ignoreDuplicates: true })
  if (budError) throw budError

  const { error: idxError } = await supabase
    .from('tracked_indices')
    .upsert(DEFAULT_TRACKED_INDICES.map((i, order) => ({ symbol: i.symbol, label: i.label, order })), { onConflict: 'user_id,symbol', ignoreDuplicates: true })
  if (idxError) throw idxError

  await saveSettings({ ...DEFAULT_SETTINGS })
}

// ─── Open Banking: caixa de revisão ───────────────────────────────────────
// Os factos do banco (bank_accounts, bank_transactions) só são lidos aqui —
// quem os escreve é a sincronização no servidor. As decisões são do
// utilizador; aceitar passa sempre por review_accept (uma só operação na BD).

export interface BankReviewData {
  bankAccounts: BankAccountLink[]
  bankTxns: BankTxn[]
  decisions: ReviewDecision[]
  // nome do titular (Definições → Bancos) — junta as transferências em nome
  // dele entre contas próprias (várias formas, uma por linha)
  holderName: string | null
  // contas próprias não ligadas (ex. fundos flexíveis → Revolut RPA)
  ownRules: OwnAccountRule[]
  // correções já feitas (as mais recentes primeiro), para "Desfazer"
  corrections: CorrectionRecord[]
}

export interface CorrectionRecord {
  id: string
  kind: CorrectionKind
  title: string
  createdAt: string
  undoneAt: string | null
}

let demoDecisions: ReviewDecision[] = []
let demoNextDecisionId = 1

function decisionFromRow(row: Row): ReviewDecision {
  return {
    id: String(row.id), bankTransactionId: String(row.bank_transaction_id),
    status: row.status as ReviewDecision['status'], kind: (row.kind ?? null) as ReviewDecision['kind'],
    transactionId: row.transaction_id === null || row.transaction_id === undefined ? null : num(row.transaction_id),
    category: (row.category ?? null) as string | null, notes: (row.notes ?? null) as string | null,
    decidedAt: (row.decided_at ?? null) as string | null,
  }
}

// `since`: só os movimentos a partir desta data (a data de início mais
// antiga das contas, com margem) — o histórico longo fica no servidor.
export async function loadBankReview(since: string): Promise<BankReviewData> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    return {
      bankAccounts: DEMO_BANK_ACCOUNTS.map(a => ({ ...a })),
      bankTxns: DEMO_BANK_TXNS.filter(b => b.bookingDate >= since).map(b => ({ ...b })),
      decisions: [...demoDecisions],
      holderName: null,
      ownRules: [...demoOwnRules],
      corrections: [],
    }
  }
  const supabase = getSupabase()
  const { data: accRows, error: accErr } = await supabase.from('bank_accounts')
    .select('id, account_id, name, currency, connection_id, last_synced_at')
  if (accErr) throw accErr
  const bankAccounts: BankAccountLink[] = ((accRows || []) as Row[]).map(r => ({
    id: String(r.id), accountId: (r.account_id ?? null) as string | null, name: String(r.name),
    currency: (r.currency ?? null) as string | null, connectionId: (r.connection_id ?? null) as string | null,
    lastSyncedAt: (r.last_synced_at ?? null) as string | null,
  }))
  if (bankAccounts.length === 0) return { bankAccounts, bankTxns: [], decisions: [], holderName: null, ownRules: [], corrections: [] }

  const bankTxns: BankTxn[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase.from('bank_transactions')
      .select('id, bank_account_id, booking_date, amount, currency, counterparty, description, bank_code, status')
      .gte('booking_date', since).order('booking_date', { ascending: false }).order('id')
      .range(from, from + PAGE_SIZE - 1)
    if (error) throw error
    for (const r of (data || []) as Row[]) {
      bankTxns.push({
        id: String(r.id), bankAccountId: String(r.bank_account_id), bookingDate: String(r.booking_date),
        amount: num(r.amount), currency: String(r.currency), counterparty: (r.counterparty ?? null) as string | null,
        description: (r.description ?? null) as string | null, bankCode: (r.bank_code ?? null) as string | null,
        status: (r.status ?? null) as string | null,
      })
    }
    if (!data || data.length < PAGE_SIZE) break
  }

  const decRows = await selectAll('review_decisions', 'decided_at', true)
  const [holderName, ownRules, corrections] = await Promise.all([loadHolderName(), loadOwnRules(), loadCorrections()])
  return { bankAccounts, bankTxns, decisions: decRows.map(decisionFromRow), holderName, ownRules, corrections }
}

// ─── Correção de movimentos já decididos ──────────────────────────────────

function correctionFromRow(r: Row): CorrectionRecord {
  return {
    id: String(r.id), kind: r.kind as CorrectionKind, title: String(r.title),
    createdAt: String(r.created_at), undoneAt: (r.undone_at ?? null) as string | null,
  }
}

// Sem a tabela (migração por aplicar) não há histórico.
async function loadCorrections(): Promise<CorrectionRecord[]> {
  const { data, error } = await getSupabase().from('review_corrections')
    .select('id, kind, title, created_at, undone_at').order('created_at', { ascending: false }).limit(100)
  if (error) return []
  return ((data || []) as Row[]).map(correctionFromRow)
}

// Uma só operação na BD por pedido (review_correct): substitui as decisões,
// apaga as transações criadas pela caixa, cria/liga a transferência e guarda
// o estado anterior.
export async function applyCorrections(items: Correction[]): Promise<CorrectionRecord[]> {
  if (isDemoMode()) throw new Error('Indisponível no modo demo.')
  const payload = items.map(c => ({
    kind: c.kind, title: c.title, bank_ids: c.bankIds, delete_txn_ids: c.deleteTxnIds,
    txn: c.txn ? toRow<Transaction>(c.txn, TXN_FIELDS) : null, link_txn_id: c.linkTxnId, link_bank_ids: c.linkBankIds,
  }))
  const { data, error } = await getSupabase().rpc('review_correct', { p_items: payload })
  if (error) throw error
  return ((data || []) as Row[]).map(correctionFromRow)
}

// 'conflict': algum destes movimentos já foi decidido outra vez depois da correção.
export async function undoCorrection(id: string): Promise<'ok' | 'conflict'> {
  if (isDemoMode()) throw new Error('Indisponível no modo demo.')
  const { error } = await getSupabase().rpc('review_correction_undo', { p_id: id })
  if (error && /conflict/.test(error.message)) return 'conflict'
  if (error) throw error
  return 'ok'
}

// ─── Contas próprias não ligadas (regras) ─────────────────────────────────

let demoOwnRules: OwnAccountRule[] = []
let demoNextRuleId = 1

function ownRuleFromRow(r: Row): OwnAccountRule {
  return {
    id: String(r.id), pattern: String(r.pattern), accountId: String(r.account_id),
    bankAccountId: (r.bank_account_id ?? null) as string | null,
  }
}

// Sem a tabela (migração por aplicar) a caixa funciona sem regras.
async function loadOwnRules(): Promise<OwnAccountRule[]> {
  const { data, error } = await getSupabase().from('bank_own_account_rules')
    .select('id, pattern, account_id, bank_account_id').order('created_at')
  if (error) {
    console.error('Falha ao carregar as regras de contas próprias', error)
    return []
  }
  return ((data || []) as Row[]).map(ownRuleFromRow)
}

export async function addOwnRule(rule: Omit<OwnAccountRule, 'id'>): Promise<OwnAccountRule> {
  if (isDemoMode()) {
    const r = { ...rule, id: `demo-rule-${demoNextRuleId++}` }
    demoOwnRules = [...demoOwnRules, r]
    return r
  }
  const { data, error } = await getSupabase().from('bank_own_account_rules')
    .insert({ pattern: rule.pattern, account_id: rule.accountId, bank_account_id: rule.bankAccountId })
    .select('id, pattern, account_id, bank_account_id').single()
  if (error) throw error
  return ownRuleFromRow(data as Row)
}

export async function deleteOwnRule(id: string): Promise<void> {
  if (isDemoMode()) {
    demoOwnRules = demoOwnRules.filter(r => r.id !== id)
    return
  }
  const { error } = await getSupabase().from('bank_own_account_rules').delete().eq('id', id)
  if (error) throw error
}

// Nome do titular, em app_settings.holder_name. Se a coluna ainda não existir
// (migração por aplicar), a caixa funciona sem ele.
async function loadHolderName(): Promise<string | null> {
  const { data, error } = await getSupabase().from('app_settings').select('holder_name').maybeSingle()
  if (error || !data) return null
  return ((data as Row).holder_name ?? null) as string | null
}

export async function saveHolderName(name: string | null): Promise<void> {
  if (isDemoMode()) return
  const { error } = await getSupabase().from('app_settings').update({ holder_name: name }).not('user_id', 'is', null)
  if (error) throw error
}

export interface AcceptResult { transactions: Transaction[]; decisions: ReviewDecision[] }

export async function acceptReviewItems(items: AcceptPayload[]): Promise<AcceptResult> {
  if (isDemoMode()) {
    ensureDemoSeeded()
    const out: AcceptResult = { transactions: [], decisions: [] }
    for (const item of items) {
      if (item.bankIds.some(id => demoDecisions.some(d => d.bankTransactionId === id))) continue
      let txnId = item.transactionId
      if (txnId === null && item.txn) {
        const added = await addTransaction(item.txn)
        out.transactions.push(added)
        txnId = added.id
      }
      for (const bankId of item.bankIds) {
        const d: ReviewDecision = {
          id: `demo-dec-${demoNextDecisionId++}`, bankTransactionId: bankId, status: 'accepted', kind: item.kind,
          transactionId: txnId, category: item.category, notes: item.notes, decidedAt: new Date().toISOString(),
        }
        demoDecisions = [...demoDecisions, d]
        out.decisions.push(d)
      }
    }
    return out
  }
  const payload = items.map(i => ({
    bank_ids: i.bankIds, kind: i.kind, transaction_id: i.transactionId,
    txn: i.txn ? toRow<Transaction>(i.txn, TXN_FIELDS) : null, category: i.category, notes: i.notes,
  }))
  const { data, error } = await getSupabase().rpc('review_accept', { p_items: payload })
  if (error) throw error
  const res = (data || {}) as { transactions?: Row[]; decisions?: Row[] }
  return {
    transactions: (res.transactions || []).map(txnFromRow),
    decisions: (res.decisions || []).map(decisionFromRow),
  }
}

export async function ignoreBankTxns(bankIds: string[], notes: string | null): Promise<ReviewDecision[]> {
  if (isDemoMode()) {
    // Como na BD (decided_at = now() da mesma gravação): ignorados juntos
    // ficam com a mesma data e hora.
    const decidedAt = new Date().toISOString()
    const added = bankIds
      .filter(id => !demoDecisions.some(d => d.bankTransactionId === id))
      .map(id => ({ id: `demo-dec-${demoNextDecisionId++}`, bankTransactionId: id, status: 'ignored' as const, kind: null, transactionId: null, category: null, notes, decidedAt }))
    demoDecisions = [...demoDecisions, ...added]
    return added
  }
  const { data, error } = await getSupabase().from('review_decisions')
    .upsert(bankIds.map(id => ({ bank_transaction_id: id, status: 'ignored', notes })), { onConflict: 'user_id,bank_transaction_id', ignoreDuplicates: true })
    .select()
  if (error) throw error
  return ((data || []) as Row[]).map(decisionFromRow)
}

// Desfazer "Ignorar": apaga a decisão — o movimento volta à caixa.
export async function unignoreBankTxns(bankIds: string[]): Promise<void> {
  if (isDemoMode()) {
    demoDecisions = demoDecisions.filter(d => !(d.status === 'ignored' && bankIds.includes(d.bankTransactionId)))
    return
  }
  const { error } = await getSupabase().from('review_decisions').delete().eq('status', 'ignored').in('bank_transaction_id', bankIds)
  if (error) throw error
}
