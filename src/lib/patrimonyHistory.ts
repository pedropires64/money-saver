import { Account, Asset, AssetValueRecord, Currency, Position, PositionValueRecord, RateInfo, Transaction } from './types'
import { convert } from './currency'
import { PendingByAccount, computeAccountBalance, computeAccountLiquidity, pendingOf } from './balance'
import { patrimonyGroup } from './accounts'
import type { PatrimonyCategory } from './assets'
import { BalancePoint, HistoryPeriod, periodStart } from './balanceHistory'

// Evolução de cada categoria do Património (Disponível, Investido, A receber,
// Bens) para a variação e o mini-gráfico de cada linha. Só leitura.
//
// - Contas: reconstruídas para trás a partir do saldo atual
//   (computeAccountBalance), tirando os movimentos posteriores a cada dia,
//   com a mesma regra de computeAccountLiquidity. Antes da data de início a
//   conta vale 0.
// - Posições de investimento: só valores reais (position_value_history e o
//   valor atual a partir de lastUpdated); num
//   dia sem nenhum registo anterior de uma posição, a categoria não tem ponto.
// - Bens: 0 antes da compra; depois o último valor registado
//   (asset_value_history, ou o valor atual a partir de lastUpdated) ou, sem
//   registo, o valor de compra.
// - Hoje: sempre o valor atual (o mesmo do cartão).
// - Tudo convertido à taxa atual, como o total. Dívidas: fora, nesta fase.
// Uma categoria com menos de 2 pontos reais (ou sem contas/bens) devolve [] → "—".

export type PatrimonyHistory = Record<PatrimonyCategory, BalancePoint[]>

export interface PatrimonyHistoryInput {
  accs: Account[]
  txns: Transaction[]
  positions: Position[]
  positionHistory: PositionValueRecord[]
  assets: Asset[]
  assetHistory: AssetValueRecord[]
  displayCurrency: Currency
  rateInfo: RateInfo
  // saídas do banco ainda sem visto: só no ponto de hoje (ver review.ts)
  pendingByAccount?: PendingByAccount
}

const MAX_POINTS = 120

function dateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function addDays(s: string, n: number): string {
  const [y, m, d] = s.split('-').map(Number)
  return dateStr(new Date(y, m - 1, d + n))
}

// Variação da liquidez de uma conta causada por uma transação (mesma regra
// de computeAccountLiquidity).
function liquidityDelta(t: Transaction, a: Account, hasPositions: boolean, positionIds: Set<string>): number {
  if (t.date < a.startDate) return 0
  if (t.txnType === 'transfer') {
    let v = 0
    if (t.accountId === a.id) v -= t.amt
    const intoPosition = hasPositions && !!t.toPositionId && positionIds.has(t.toPositionId)
    if (t.toAccountId === a.id && !intoPosition) v += t.toAmt ?? t.amt
    return v
  }
  return t.accountId === a.id ? (t.accountAmt ?? t.amt) : 0
}

// Último valor registado até `day` (inclusive); null se não houver.
function lastValue(records: { date: string; value: number }[], day: string): number | null {
  let best: { date: string; value: number } | null = null
  for (const r of records) if (r.date <= day && (!best || r.date >= best.date)) best = r
  return best ? best.value : null
}

// Valor de uma conta em cada dia de `days` (moeda da conta); null = sem dado real.
function accountSeries(a: Account, input: PatrimonyHistoryInput, days: string[], today: string): (number | null)[] {
  const { txns, positions, positionHistory, rateInfo } = input
  const own = a.type === 'invest' ? positions.filter(p => p.accountId === a.id) : []
  const hasPositions = own.length > 0
  const positionIds = new Set(positions.map(p => p.id))
  const final = computeAccountBalance(a, txns, positions, rateInfo)
  const finalLiq = computeAccountLiquidity(a, txns, positions)

  // Variação por data; os dias são percorridos do fim para o início.
  const byDate = new Map<string, number>()
  for (const t of txns) {
    const v = liquidityDelta(t, a, hasPositions, positionIds)
    if (v) byDate.set(t.date, (byDate.get(t.date) ?? 0) + v)
  }
  // O valor atual de cada posição também é um registo real, com data lastUpdated.
  const histOf = new Map(own.map(p => [p.id, [...positionHistory.filter(h => h.positionId === p.id), { date: p.lastUpdated, value: p.currentValue }]]))

  const out: (number | null)[] = new Array(days.length)
  let after = 0 // soma das variações com data > dia
  for (const [d, v] of byDate) if (d > today) after += v
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i]
    if (day === today) { out[i] = final + pendingOf(input.pendingByAccount, a.id); after += byDate.get(day) ?? 0; continue }
    if (day < a.startDate) { out[i] = 0; after += byDate.get(day) ?? 0; continue }
    // Liquidez no fim do dia: a atual menos tudo o que veio depois.
    const liq = finalLiq - after
    let posValue = 0
    let known = true
    for (const p of own) {
      const v = lastValue(histOf.get(p.id) ?? [], day)
      if (v === null) { known = false; break }
      posValue += convert(v, p.currency, a.currency, rateInfo.rate)
    }
    out[i] = known ? liq + posValue : null
    after += byDate.get(day) ?? 0
  }
  return out
}

function assetSeries(a: Asset, history: AssetValueRecord[], days: string[], today: string): number[] {
  // O valor atual também é um registo real, com data lastUpdated.
  const own = [...history.filter(h => h.assetId === a.id), { date: a.lastUpdated, value: a.currentValue }]
  return days.map(day => {
    if (day === today) return a.currentValue
    if (day < a.purchaseDate) return 0
    return lastValue(own, day) ?? a.purchaseValue
  })
}

export function patrimonyHistory(input: PatrimonyHistoryInput, period: HistoryPeriod, today: string): PatrimonyHistory {
  const { accs, assets, assetHistory, displayCurrency, rateInfo } = input
  const empty: PatrimonyHistory = { disponivel: [], investido: [], receber: [], bens: [] }
  const starts = [...accs.map(a => a.startDate), ...assets.map(a => a.purchaseDate)].filter(d => d <= today)
  if (starts.length === 0) return empty
  const earliest = starts.reduce((m, d) => (d < m ? d : m))
  const from = periodStart(period, today, earliest)
  const days: string[] = []
  for (let d = from; d <= today; d = addDays(d, 1)) days.push(d)

  const sums: Record<PatrimonyCategory, (number | null)[]> = {
    disponivel: days.map(() => 0), investido: days.map(() => 0), receber: days.map(() => 0), bens: days.map(() => 0),
  }
  const used: Record<PatrimonyCategory, boolean> = { disponivel: false, investido: false, receber: false, bens: false }
  const add = (cat: PatrimonyCategory, series: (number | null)[], currency: Currency) => {
    used[cat] = true
    const acc = sums[cat]
    series.forEach((v, i) => {
      if (acc[i] === null) return
      acc[i] = v === null ? null : (acc[i] as number) + convert(v, currency, displayCurrency, rateInfo.rate)
    })
  }
  for (const a of accs) add(patrimonyGroup(a), accountSeries(a, input, days, today), a.currency)
  for (const a of assets) add('bens', assetSeries(a, assetHistory, days, today), a.currency)

  const result = { ...empty }
  for (const cat of Object.keys(sums) as PatrimonyCategory[]) {
    if (!used[cat]) continue
    // Só a parte contínua com dados reais: a partir do último dia sem dado.
    const pts: BalancePoint[] = []
    const lastGap = sums[cat].lastIndexOf(null)
    sums[cat].forEach((v, i) => { if (i > lastGap) pts.push({ date: days[i], value: v as number }) })
    if (pts.length < 2) continue
    result[cat] = sample(pts)
  }
  return result
}

function sample(pts: BalancePoint[]): BalancePoint[] {
  if (pts.length <= MAX_POINTS) return pts
  const step = (pts.length - 1) / (MAX_POINTS - 1)
  const out: BalancePoint[] = []
  for (let i = 0; i < MAX_POINTS; i++) out.push(pts[Math.round(i * step)])
  return out
}
