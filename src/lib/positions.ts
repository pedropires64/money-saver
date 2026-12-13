import { Currency, Position, PositionValueRecord, RateInfo, PositionType, Transaction } from './types'
import { convert } from './currency'

export const POSITION_TYPE_OPTIONS: Array<{ v: PositionType; label: string }> = [
  { v: 'etf', label: 'ETF' },
  { v: 'stock', label: 'Ação' },
  { v: 'fund', label: 'Fundo' },
  { v: 'pillar3a', label: 'Pilar 3a' },
  { v: 'crypto', label: 'Cripto' },
  { v: 'other', label: 'Outro' },
]

export function positionTypeLabel(t: PositionType): string {
  return POSITION_TYPE_OPTIONS.find(o => o.v === t)?.label || t
}

// "Valor investido" nunca é guardado — deriva-se da soma das transferências
// com destino a esta posição específica (toPositionId), no valor realmente
// recebido por ela (toAmt).
export function computeInvestedAmount(positionId: string, allTxns: Transaction[]): number {
  return allTxns
    .filter(t => t.txnType === 'transfer' && t.toPositionId === positionId)
    .reduce((s, t) => s + (t.toAmt ?? t.amt), 0)
}

export interface Gain {
  amount: number
  pct: number | null   // null quando ainda não há nada investido (evita divisão por zero)
}

export function computeGain(position: Position, allTxns: Transaction[]): Gain {
  const invested = computeInvestedAmount(position.id, allTxns)
  const amount = position.currentValue - invested
  const pct = invested > 0 ? (amount / invested) * 100 : null
  return { amount, pct }
}

export interface ValuePoint { date: string; value: number }

// Evolução do valor total investido — para cada data com pelo menos um
// PositionValueRecord, soma o último valor conhecido de cada posição nessa
// data (uma posição que ainda não existia nessa data conta 0). Converte
// sempre com a taxa de câmbio atual, tal como o resto da app (nunca taxas
// históricas) — ver src/lib/balance.ts para o mesmo princípio nos saldos.
export function computeTotalValueHistory(
  positions: Position[], history: PositionValueRecord[], displayCurrency: Currency, rateInfo: RateInfo
): ValuePoint[] {
  const dates = Array.from(new Set(history.map(h => h.date))).sort()
  const sortedByPosition = new Map<string, PositionValueRecord[]>(
    positions.map(p => [p.id, history.filter(h => h.positionId === p.id).sort((a, b) => a.date.localeCompare(b.date))])
  )
  return dates.map(date => {
    let total = 0
    for (const p of positions) {
      const records = sortedByPosition.get(p.id) || []
      let latest: PositionValueRecord | null = null
      for (const r of records) {
        if (r.date > date) break
        latest = r
      }
      if (latest) total += convert(latest.value, p.currency, displayCurrency, rateInfo.rate)
    }
    return { date, value: total }
  })
}
