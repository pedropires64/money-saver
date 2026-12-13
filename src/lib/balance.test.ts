import { describe, expect, it } from 'vitest'
import { Account, Transaction } from './types'
import { balanceUpdateTxn, computeAccountBalance, isCountedTxn } from './balance'

const RPA: Account = { id: 'rpa', name: 'Revolut RPA', type: 'bank', currency: 'EUR', startingBalance: 1000, startDate: '2026-11-01' }

describe('Atualizar saldo (conta remunerada)', () => {
  it('diferença a mais → receita "juros", que conta nas estatísticas', () => {
    const t = balanceUpdateTxn(RPA, 1000, 1003.17, '2026-12-04')!
    expect(t).toMatchObject({ txnType: 'income', cat: 'juros', amt: 3.17, accountId: 'rpa', currency: 'EUR' })
    expect(isCountedTxn({ ...t, id: 1 } as Transaction)).toBe(true)
    expect(computeAccountBalance(RPA, [{ ...t, id: 1 } as Transaction])).toBeCloseTo(1003.17)
  })

  it('diferença a menos → ajuste fora das estatísticas', () => {
    const t = balanceUpdateTxn(RPA, 1000, 999.5, '2026-12-04')!
    expect(t).toMatchObject({ txnType: 'adjustment', amt: -0.5 })
    expect(isCountedTxn({ ...t, id: 1 } as Transaction)).toBe(false)
    expect(computeAccountBalance(RPA, [{ ...t, id: 1 } as Transaction])).toBeCloseTo(999.5)
  })

  it('sem diferença → nada', () => {
    expect(balanceUpdateTxn(RPA, 1000.004, 1000, '2026-12-04')).toBeNull()
  })
})
