import { describe, expect, it } from 'vitest'
import { Account, Asset, AssetValueRecord, Position, PositionValueRecord, RateInfo, Transaction } from './types'
import { computePatrimonyTotals, PatrimonyCategory } from './assets'
import { patrimonyHistory, PatrimonyHistoryInput } from './patrimonyHistory'

// Contas, posições e bens fictícios.
const acc = (id: string, p: Partial<Account> = {}): Account =>
  ({ id, name: id, type: 'bank', currency: 'EUR', startingBalance: 0, startDate: '2026-11-01', ...p })
const t = (id: number, p: Partial<Transaction>): Transaction =>
  ({ id, desc: 'x', cat: 'outros', amt: 0, date: '2026-11-01', currency: 'EUR', accountId: 'a', txnType: 'expense', ...p })
const pos = (id: string, p: Partial<Position> = {}): Position =>
  ({ id, accountId: 'i', name: id, type: 'etf', currency: 'EUR', currentValue: 0, valueSource: 'manual', lastUpdated: '2026-12-05', ...p } as Position)

const TODAY = '2026-12-05'
const RATE: RateInfo = { rate: 0.95, date: TODAY, source: 'fresh' } as RateInfo
const ACCS = [
  acc('a', { startingBalance: 1000 }),
  acc('c', { currency: 'CHF', startingBalance: 200, startDate: '2026-11-20' }),
  acc('i', { type: 'invest', startingBalance: 5000 }),
  acc('n', { type: 'invest', startingBalance: 300, startDate: '2026-11-15' }),   // sem posições
  acc('r', { type: 'receive', startingBalance: 80 }),
]
const POSITIONS = [pos('p1', { currentValue: 5200 }), pos('p2', { currency: 'CHF', currentValue: 900 })]
const POS_HIST: PositionValueRecord[] = [
  { id: 'h1', positionId: 'p1', date: '2026-11-10', value: 5000, source: 'manual' },
  { id: 'h2', positionId: 'p2', date: '2026-11-20', value: 850, source: 'manual' },
  { id: 'h3', positionId: 'p1', date: '2026-12-01', value: 5100, source: 'manual' },
]
const ASSETS: Asset[] = [
  { id: 'b1', name: 'carro', type: 'vehicle', currency: 'EUR', purchaseValue: 20000, purchaseDate: '2025-06-01', currentValue: 18000, lastUpdated: TODAY },
  { id: 'b2', name: 'relógio', type: 'watch', currency: 'CHF', purchaseValue: 1000, purchaseDate: '2026-11-25', currentValue: 1100, lastUpdated: TODAY },
]
const ASSET_HIST: AssetValueRecord[] = [{ id: 'v1', assetId: 'b1', date: '2026-10-01', value: 19000 }]
const TXNS = [
  t(1, { amt: -100, date: '2026-11-10' }),
  t(2, { amt: 2000, txnType: 'income', date: '2026-11-25' }),
  t(3, { txnType: 'transfer', amt: 300, accountId: 'a', toAccountId: 'i', date: '2026-12-01' }),
  t(4, { amt: -50, accountId: 'c', currency: 'CHF', date: '2026-12-02' }),
  t(5, { amt: -20, date: '2026-12-20' }),   // data futura
  t(6, { amt: -15, accountId: 'r', date: '2026-11-28' }),
  t(7, { txnType: 'transfer', amt: 100, accountId: 'a', toAccountId: 'i', toPositionId: 'p1', date: '2026-11-30' }),
]
const INPUT: PatrimonyHistoryInput = {
  accs: ACCS, txns: TXNS, positions: POSITIONS, positionHistory: POS_HIST,
  assets: ASSETS, assetHistory: ASSET_HIST, displayCurrency: 'EUR', rateInfo: RATE,
}
const CATS: PatrimonyCategory[] = ['disponivel', 'investido', 'receber', 'bens']

describe('evolução das categorias do Património', () => {
  it('o último ponto de cada categoria é igual ao valor mostrado no cartão', () => {
    for (const cur of ['EUR', 'CHF'] as const) {
      const input = { ...INPUT, displayCurrency: cur }
      const totals = computePatrimonyTotals(ACCS, TXNS, POSITIONS, ASSETS, [], [], cur, RATE)
      for (const p of ['7D', '1M', 'YTD', 'ALL'] as const) {
        const h = patrimonyHistory(input, p, TODAY)
        for (const c of CATS) {
          const last = h[c][h[c].length - 1]
          expect(last.date).toBe(TODAY)
          expect(last.value).toBeCloseTo(totals.byCategory[c], 6)
        }
      }
    }
  })

  it('reconstrói contas para trás e vale 0 antes da data de início', () => {
    const h = patrimonyHistory(INPUT, '1M', TODAY)
    const at = (d: string) => h.disponivel.find(p => p.date === d)!.value
    expect(at('2026-11-09')).toBeCloseTo(1000, 6)          // só a conta "a"; "c" ainda não começou
    expect(at('2026-11-10')).toBeCloseTo(900, 6)
    expect(at('2026-11-20')).toBeCloseTo(900 + 200 / 0.95, 6)
  })

  it('investido só tem pontos a partir do dia em que todas as posições têm registo', () => {
    const h = patrimonyHistory(INPUT, '1M', TODAY)
    expect(h.investido[0].date).toBe('2026-11-20')
  })

  it('sem registos reais suficientes devolve [] ("—")', () => {
    const h = patrimonyHistory({ ...INPUT, positionHistory: [] }, '1M', TODAY)
    expect(h.investido).toEqual([])                         // só o valor de hoje
    const none = patrimonyHistory({ ...INPUT, accs: ACCS.filter(a => a.type !== 'receive') }, '1M', TODAY)
    expect(none.receber).toEqual([])                        // categoria sem contas
  })

  it('bens: 0 antes da compra, último registo, ou valor de compra', () => {
    const h = patrimonyHistory(INPUT, '1M', TODAY)
    const at = (d: string) => h.bens.find(p => p.date === d)!.value
    expect(at('2026-11-24')).toBeCloseTo(19000, 6)
    expect(at('2026-11-25')).toBeCloseTo(19000 + 1000 / 0.95, 6)
  })

  it('o valor atual conta a partir de lastUpdated, não só hoje', () => {
    const assets = [{ ...ASSETS[0], lastUpdated: '2026-11-20' }]
    const h = patrimonyHistory({ ...INPUT, assets }, '1M', TODAY)
    expect(h.bens.find(p => p.date === '2026-11-19')!.value).toBeCloseTo(19000, 6)
    expect(h.bens.find(p => p.date === '2026-11-20')!.value).toBeCloseTo(18000, 6)
  })
})
