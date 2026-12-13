import { Account, Currency, Transaction } from './types'
import { convert } from './currency'
import { PendingByAccount, pendingOf } from './balance'

// Evolução do saldo disponível (contas à ordem e dinheiro) ao longo do tempo,
// para o gráfico do ecrã principal. Só leitura: reconstrói o saldo de cada
// dia com a mesma regra de computeAccountBalance (saldo de partida +
// movimentos a partir de startDate) e converte à taxa atual, como o total.
// Uma conta só conta a partir da sua data de início. O último ponto inclui
// também movimentos com data futura, para bater sempre com o total mostrado.

export type HistoryPeriod = '1D' | '7D' | '1M' | 'YTD' | '1A' | 'ALL'
export interface BalancePoint { date: string; value: number }

const MAX_POINTS = 180

function dateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function parse(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
function addDays(s: string, n: number): string {
  const d = parse(s)
  d.setDate(d.getDate() + n)
  return dateStr(d)
}

export function isAvailableAccount(a: Account): boolean {
  return a.type === 'bank' || a.type === 'cash'
}

// Efeito de uma transação no saldo de uma conta sem posições.
function effectOn(t: Transaction, accountId: string): number {
  if (t.txnType === 'transfer') {
    let v = 0
    if (t.accountId === accountId) v -= t.amt
    if (t.toAccountId === accountId) v += t.toAmt ?? t.amt
    return v
  }
  return t.accountId === accountId ? (t.accountAmt ?? t.amt) : 0
}

export function periodStart(period: HistoryPeriod, today: string, earliest: string): string {
  const start = period === '1D' ? addDays(today, -1)
    : period === '7D' ? addDays(today, -7)
    : period === '1M' ? addDays(today, -30)
    : period === 'YTD' ? `${today.slice(0, 4)}-01-01`
    : period === '1A' ? addDays(today, -365)
    : earliest
  return start < earliest ? earliest : start
}

export function availableBalanceHistory(
  accs: Account[], allTxns: Transaction[], displayCurrency: Currency, rate: number,
  period: HistoryPeriod, today: string,
  // saídas do banco ainda sem visto: só no ponto de hoje (ver review.ts)
  pendingByAccount?: PendingByAccount,
): BalancePoint[] {
  const avail = accs.filter(isAvailableAccount)
  if (avail.length === 0) return []
  const earliest = avail.reduce((m, a) => (a.startDate < m ? a.startDate : m), avail[0].startDate)
  if (earliest > today) return []
  const from = periodStart(period, today, earliest)

  // Variação diária de cada conta (na moeda de apresentação), por data.
  const daily = new Map<string, number>()
  let future = 0
  for (const a of avail) {
    for (const t of allTxns) {
      if (t.date < a.startDate) continue
      const v = effectOn(t, a.id)
      if (!v) continue
      const disp = convert(v, a.currency, displayCurrency, rate)
      if (t.date > today) future += disp
      else daily.set(t.date, (daily.get(t.date) ?? 0) + disp)
    }
  }
  const startOf = new Map<string, number>()
  for (const a of avail) startOf.set(a.startDate, (startOf.get(a.startDate) ?? 0) + convert(a.startingBalance, a.currency, displayCurrency, rate))

  // Saldo acumulado até ao dia anterior ao início do período.
  let running = 0
  for (const [d, v] of daily) if (d < from) running += v
  for (const [d, v] of startOf) if (d < from) running += v

  const out: BalancePoint[] = []
  for (let d = from; d <= today; d = addDays(d, 1)) {
    running += (daily.get(d) ?? 0) + (startOf.get(d) ?? 0)
    out.push({ date: d, value: running })
  }
  let pendingToday = 0
  for (const a of avail) pendingToday += convert(pendingOf(pendingByAccount, a.id), a.currency, displayCurrency, rate)
  out[out.length - 1] = { date: today, value: running + future + pendingToday }

  if (out.length <= MAX_POINTS) return out.map(p => ({ ...p, value: Math.round(p.value * 100) / 100 }))
  // Períodos longos: amostra uniforme, mantendo sempre o primeiro e o último.
  const step = (out.length - 1) / (MAX_POINTS - 1)
  const sampled: BalancePoint[] = []
  for (let i = 0; i < MAX_POINTS; i++) sampled.push(out[Math.round(i * step)])
  return sampled.map(p => ({ ...p, value: Math.round(p.value * 100) / 100 }))
}

// Variação do período: absoluta e relativa (null se o início for 0).
export function periodChange(points: BalancePoint[]): { amount: number; ratio: number | null } | null {
  if (points.length < 2) return null
  const a = points[0].value, b = points[points.length - 1].value
  return { amount: b - a, ratio: Math.abs(a) < 0.005 ? null : (b - a) / Math.abs(a) }
}
