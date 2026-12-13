import { describe, expect, it } from 'vitest'
import { Account, Transaction } from './types'
import { availableBalanceHistory, periodChange, periodStart } from './balanceHistory'
import { computeAccountBalance } from './balance'
import { convert } from './currency'

// Contas e valores fictícios.
const acc = (id: string, p: Partial<Account> = {}): Account =>
  ({ id, name: id, type: 'bank', currency: 'EUR', startingBalance: 0, startDate: '2026-11-01', ...p })
const t = (id: number, p: Partial<Transaction>): Transaction =>
  ({ id, desc: 'x', cat: 'outros', amt: 0, date: '2026-11-01', currency: 'EUR', accountId: 'a', txnType: 'expense', ...p })

const TODAY = '2026-12-05'
const A = acc('a', { startingBalance: 1000 })
const CHF = acc('c', { currency: 'CHF', startingBalance: 200, startDate: '2026-11-20' })
const INV = acc('i', { type: 'invest', startingBalance: 50_000 })
const TXNS = [
  t(1, { amt: -100, date: '2026-11-10' }),
  t(2, { amt: 2000, txnType: 'income', date: '2026-11-25' }),
  t(3, { txnType: 'transfer', amt: 300, accountId: 'a', toAccountId: 'i', date: '2026-12-01' }),
  t(4, { amt: -50, accountId: 'c', currency: 'CHF', date: '2026-12-02' }),
  t(5, { amt: -20, date: '2026-12-20' }),   // data futura
  t(6, { amt: -999, date: '2026-10-01' }),  // antes do início da conta
]

describe('evolução do saldo disponível', () => {
  const rate = 0.95
  const total = [A, CHF].reduce((s, a) => s + convert(computeAccountBalance(a, TXNS), a.currency, 'EUR', rate), 0)

  it('o último ponto é igual ao total do ecrã (inclui datas futuras)', () => {
    for (const p of ['1D', '7D', '1M', 'YTD', '1A', 'ALL'] as const) {
      const h = availableBalanceHistory([A, CHF, INV], TXNS, 'EUR', rate, p, TODAY)
      expect(h[h.length - 1].date).toBe(TODAY)
      expect(h[h.length - 1].value).toBeCloseTo(total, 2)
    }
  })

  it('ignora contas de investimento e movimentos antes do início de cada conta', () => {
    const h = availableBalanceHistory([A, CHF, INV], TXNS, 'EUR', rate, 'ALL', TODAY)
    expect(h[0]).toEqual({ date: '2026-11-01', value: 1000 })
    expect(h.find(p => p.date === '2026-11-10')!.value).toBe(900)
    expect(h.find(p => p.date === '2026-11-19')!.value).toBe(900)
    // a conta CHF entra no seu dia de início, convertida
    expect(h.find(p => p.date === '2026-11-20')!.value).toBeCloseTo(900 + 200 / rate, 2)
  })

  it('início do período: nunca antes da primeira conta', () => {
    expect(periodStart('1D', TODAY, '2026-01-01')).toBe('2026-12-04')
    expect(periodStart('7D', TODAY, '2026-01-01')).toBe('2026-11-28')
    expect(periodStart('YTD', TODAY, '2026-01-01')).toBe('2026-01-01')
    expect(periodStart('1A', TODAY, '2026-11-01')).toBe('2026-11-01')
  })

  it('períodos longos ficam com no máximo 180 pontos, com o primeiro e o último', () => {
    const old = acc('o', { startDate: '2020-01-01', startingBalance: 10 })
    const h = availableBalanceHistory([old], [], 'EUR', 1, 'ALL', TODAY)
    expect(h.length).toBe(180)
    expect(h[0].date).toBe('2020-01-01')
    expect(h[h.length - 1].date).toBe(TODAY)
  })

  it('sem contas disponíveis ou a começar no futuro: sem pontos', () => {
    expect(availableBalanceHistory([INV], TXNS, 'EUR', 1, '1M', TODAY)).toEqual([])
    expect(availableBalanceHistory([acc('f', { startDate: '2027-01-01' })], [], 'EUR', 1, '1M', TODAY)).toEqual([])
  })

  it('variação do período', () => {
    expect(periodChange([{ date: 'a', value: 100 }, { date: 'b', value: 108.4 }])).toEqual({ amount: expect.closeTo(8.4, 6), ratio: expect.closeTo(0.084, 6) })
    expect(periodChange([{ date: 'a', value: 0 }, { date: 'b', value: 50 }])?.ratio).toBeNull()
    expect(periodChange([{ date: 'a', value: 5 }])).toBeNull()
  })
})
