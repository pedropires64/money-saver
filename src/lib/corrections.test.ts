import { describe, expect, it } from 'vitest'
import { Account, BankAccountLink, BankTxn, ReviewDecision, Transaction } from './types'
import { OwnAccountRule } from './bankRules'
import { Correction, applyCorrectionsLocally, findCorrections } from './corrections'
import { buildReview } from './review'
import { computeAccountBalance, isCountedTxn } from './balance'

// Nomes e valores fictícios; reproduz os casos de novembro.
const START = '2026-11-01'
const acc = (id: string, name: string, currency: 'EUR' | 'CHF' = 'EUR', type: Account['type'] = 'bank', startDate = START): Account =>
  ({ id, name, currency, type, startingBalance: 0, startDate })
const CAIXA = acc('caixa', 'Caixa')
const REV = acc('rev', 'Revolut EUR')
const REVCHF = acc('revchf', 'Revolut CHF', 'CHF')
const RPA = acc('rpa', 'Revolut RPA')
const ROBO = acc('robo', 'Revolut Robo', 'EUR', 'invest')
const ACCS = [CAIXA, REV, REVCHF, RPA, ROBO]
const BANK_ACCS: BankAccountLink[] = [
  { id: 'b-caixa', accountId: 'caixa', name: 'Conta', currency: 'EUR', connectionId: 'c1', lastSyncedAt: null },
  { id: 'b-rev', accountId: 'rev', name: 'Conta', currency: 'EUR', connectionId: 'c2', lastSyncedAt: null },
  { id: 'b-revchf', accountId: 'revchf', name: 'Conta', currency: 'CHF', connectionId: 'c2', lastSyncedAt: null },
]
const RULES: OwnAccountRule[] = [
  { id: 'r1', pattern: 'Fundos Monetários Flexíveis', accountId: 'rpa', bankAccountId: 'b-rev' },
  { id: 'r2', pattern: 'Robo portfolio', accountId: 'robo', bankAccountId: 'b-rev' },
]

function bt(id: string, bankAccountId: string, bookingDate: string, amount: number, p: Partial<BankTxn> = {}): BankTxn {
  return { id, bankAccountId, bookingDate, amount, currency: bankAccountId === 'b-revchf' ? 'CHF' : 'EUR', counterparty: null, description: null, bankCode: null, status: 'BOOK', ...p }
}
function txn(id: number, p: Partial<Transaction>): Transaction {
  return { id, desc: 'x', cat: 'outros', amt: 0, date: START, currency: 'EUR', accountId: null, txnType: 'expense', ...p }
}
function dec(bankTransactionId: string, p: Partial<ReviewDecision>): ReviewDecision {
  return { id: `d-${bankTransactionId}`, bankTransactionId, status: 'accepted', kind: 'new', transactionId: null, category: null, notes: null, decidedAt: '2026-11-20T10:00:00Z', ...p }
}

function find(bankTxns: BankTxn[], decisions: ReviewDecision[], txns: Transaction[], holderName: string | null = 'Joana Maria Silva') {
  return findCorrections({ bankAccounts: BANK_ACCS, bankTxns, decisions, txns, accs: ACCS, rate: 0.95, ownRules: RULES, holderName })
}
function apply(cs: Correction[], txns: Transaction[], decisions: ReviewDecision[]) {
  let next = 1000
  return applyCorrectionsLocally(cs, txns, decisions, () => next++, '2026-12-05T10:00:00Z')
}
const counted = (ts: Transaction[]) => ts.filter(isCountedTxn)

describe('correção de carregamentos', () => {
  const top = bt('t', 'b-rev', '2026-11-10', 50, { bankCode: 'TOPUP', description: 'Apple Pay Top-Up by *1234' })
  const load = bt('l', 'b-caixa', '2026-11-12', -50, { description: 'CAR WAL REVOLUT 1' })

  it('receita (Revolut) + despesa (Caixa) → uma só transferência, sem receita nem despesa', () => {
    const txns = [txn(1, { txnType: 'income', amt: 50, accountId: 'rev', date: '2026-11-10' }), txn(2, { txnType: 'expense', amt: -50, accountId: 'caixa', date: '2026-11-12' })]
    const decisions = [dec('t', { transactionId: 1 }), dec('l', { transactionId: 2 })]
    const cs = find([top, load], decisions, txns)
    expect(cs).toHaveLength(1)
    expect([...cs[0].deleteTxnIds].sort()).toEqual([1, 2])
    expect(cs[0]).toMatchObject({ kind: 'topup', linkBankIds: ['l', 't'], txn: { txnType: 'transfer', accountId: 'caixa', toAccountId: 'rev', amt: 50, toAmt: 50 } })
    const r = apply(cs, txns, decisions)
    expect(counted(r.txns)).toHaveLength(0)
    expect(computeAccountBalance(CAIXA, r.txns)).toBe(-50)
    expect(computeAccountBalance(REV, r.txns)).toBe(50)
    // idempotente: depois de corrigido não há mais nada, e a caixa não volta a propor
    expect(find([top, load], r.decisions, r.txns)).toHaveLength(0)
    expect(buildReview({ bankAccounts: BANK_ACCS, bankTxns: [top, load], decisions: r.decisions, txns: r.txns, accs: ACCS, recurring: [], rate: 0.95, today: '2026-12-05' }).items).toHaveLength(0)
  })

  it('receita (Revolut) + Caixa ignorada → transferência com os dois lados', () => {
    const txns = [txn(1, { txnType: 'income', amt: 50, accountId: 'rev', date: '2026-11-10' })]
    const decisions = [dec('t', { transactionId: 1 }), dec('l', { status: 'ignored', kind: null })]
    const cs = find([top, load], decisions, txns)
    expect(cs[0]).toMatchObject({ kind: 'topup', deleteTxnIds: [1], bankIds: ['l', 't'] })
    expect(computeAccountBalance(CAIXA, apply(cs, txns, decisions).txns)).toBe(-50)
  })

  it('lado da Caixa por decidir e Revolut como receita → transferência', () => {
    const txns = [txn(1, { txnType: 'income', amt: 50, accountId: 'rev', date: '2026-11-10' })]
    const cs = find([top, load], [dec('t', { transactionId: 1 })], txns)
    expect(cs[0]).toMatchObject({ kind: 'topup', linkBankIds: ['l', 't'] })
  })

  it('Caixa aceite como despesa e Revolut já ligada a uma transferência → liga à que existe', () => {
    const txns = [txn(5, { txnType: 'transfer', amt: 50, toAmt: 50, accountId: 'caixa', toAccountId: 'rev', date: '2026-11-10' }), txn(6, { amt: -50, accountId: 'caixa', date: '2026-11-12' })]
    const decisions = [dec('t', { kind: 'transfer', transactionId: 5 }), dec('l', { transactionId: 6 })]
    const cs = find([top, load], decisions, txns)
    expect(cs[0]).toMatchObject({ linkTxnId: 5, txn: null, deleteTxnIds: [6] })
    const r = apply(cs, txns, decisions)
    expect(r.txns.map(t => t.id)).toEqual([5])
  })

  it('par já certo, ou ligado a uma transação registada à mão: nada a corrigir', () => {
    const t5 = txn(5, { txnType: 'transfer', amt: 50, toAmt: 50, accountId: 'caixa', toAccountId: 'rev', date: '2026-11-10' })
    expect(find([top, load], [dec('t', { kind: 'transfer', transactionId: 5 }), dec('l', { kind: 'transfer', transactionId: 5 })], [t5])).toHaveLength(0)
    const manual = txn(7, { txnType: 'income', amt: 50, accountId: 'rev', date: '2026-11-10' })
    expect(find([top, load], [dec('t', { kind: 'matched', transactionId: 7 })], [manual])).toHaveLength(0)
  })

  it('TOPUP de terceiros ou sem par na Caixa continua receita', () => {
    const stripe = bt('s', 'b-rev', '2026-11-10', 300, { bankCode: 'TOPUP', description: 'SHOPIFY Payment from Stripe' })
    expect(find([stripe, top], [dec('s', { transactionId: 1 }), dec('t', { transactionId: 2 })],
      [txn(1, { txnType: 'income', amt: 300, accountId: 'rev' }), txn(2, { txnType: 'income', amt: 50, accountId: 'rev' })])).toHaveLength(0)
  })
})

describe('correção dos fundos flexíveis (RPA)', () => {
  it('resgate ignorado → transferência RPA → Revolut EUR', () => {
    const b = bt('f', 'b-rev', '2026-11-08', 40, { bankCode: 'TRANSFER', description: 'From Fundos Monetários Flexíveis' })
    const cs = find([b], [dec('f', { status: 'ignored', kind: null })], [])
    expect(cs[0]).toMatchObject({ kind: 'rule', title: 'Levantamento de Revolut RPA', txn: { accountId: 'rpa', toAccountId: 'rev', amt: 40 } })
    const r = apply(cs, [], [dec('f', { status: 'ignored', kind: null })])
    expect(computeAccountBalance(REV, r.txns)).toBe(40)
    expect(computeAccountBalance(RPA, r.txns)).toBe(-40)
  })

  it('resgate aceite como receita → transferência, deixa de contar como receita', () => {
    const b = bt('f', 'b-rev', '2026-12-01', 40, { bankCode: 'TRANSFER', description: 'From Fundos Monetários Flexíveis' })
    const txns = [txn(1, { txnType: 'income', amt: 40, accountId: 'rev', date: '2026-12-01' })]
    const r = apply(find([b], [dec('f', { transactionId: 1 })], txns), txns, [dec('f', { transactionId: 1 })])
    expect(counted(r.txns)).toHaveLength(0)
  })

  it('depósito junto por engano a uma entrada de terceiro na Caixa → RPA; a entrada volta à caixa', () => {
    const f = bt('f', 'b-rev', '2026-11-10', -150, { bankCode: 'TRANSFER', description: 'To Fundos Monetários Flexíveis' })
    const c = bt('c', 'b-caixa', '2026-11-11', 150, { description: 'TFI ANA LOPES FERREIRA' })
    const txns = [txn(9, { txnType: 'transfer', amt: 150, toAmt: 150, accountId: 'rev', toAccountId: 'caixa', date: '2026-11-10' })]
    const decisions = [dec('f', { kind: 'transfer', transactionId: 9 }), dec('c', { kind: 'transfer', transactionId: 9 })]
    const cs = find([f, c], decisions, txns)
    expect(cs).toHaveLength(1)
    expect(cs[0]).toMatchObject({ kind: 'rule', bankIds: ['f', 'c'], linkBankIds: ['f'], deleteTxnIds: [9], txn: { accountId: 'rev', toAccountId: 'rpa' } })
    const r = apply(cs, txns, decisions)
    const review = buildReview({ bankAccounts: BANK_ACCS, bankTxns: [f, c], decisions: r.decisions, txns: r.txns, accs: ACCS, recurring: [], rate: 0.95, today: '2026-12-05', ownRules: RULES })
    expect(review.items).toHaveLength(1)
    expect(review.items[0]).toMatchObject({ kind: 'new', key: 'c', amount: 150 })
  })
})

describe('transferências falsas', () => {
  it('pagamento a terceiro em CHF + recebimento de outro em EUR → os dois voltam à caixa', () => {
    const o = bt('o', 'b-revchf', '2026-11-10', -95, { bankCode: 'TRANSFER', counterparty: 'Rui Costa', description: 'To Rui C' })
    const i = bt('i', 'b-rev', '2026-11-10', 100, { bankCode: 'TRANSFER', counterparty: 'Ana Lopes', description: 'From Ana L' })
    const txns = [txn(3, { txnType: 'transfer', amt: 95, toAmt: 100, currency: 'CHF', accountId: 'revchf', toAccountId: 'rev', date: '2026-11-10' })]
    const decisions = [dec('o', { kind: 'transfer', transactionId: 3 }), dec('i', { kind: 'transfer', transactionId: 3 })]
    const cs = find([o, i], decisions, txns)
    expect(cs[0]).toMatchObject({ kind: 'false_transfer', deleteTxnIds: [3], linkBankIds: [], txn: null })
    const r = apply(cs, txns, decisions)
    expect(r.txns).toHaveLength(0)
    expect(r.decisions).toHaveLength(0)
  })

  it('câmbio, carregamento ou transferência em nome do titular: fica', () => {
    const o = bt('o', 'b-rev', '2026-11-10', -100, { bankCode: 'TRANSFER', description: 'Sent from Revolut To JOANA MARIA SILVA' })
    const i = bt('i', 'b-caixa', '2026-11-11', 100, { description: 'TFI JOANA MARIA SIL' })
    const t = txn(3, { txnType: 'transfer', amt: 100, toAmt: 100, accountId: 'rev', toAccountId: 'caixa' })
    const decisions = [dec('o', { kind: 'transfer', transactionId: 3 }), dec('i', { kind: 'transfer', transactionId: 3 })]
    expect(find([o, i], decisions, [t])).toHaveLength(0)
    // sem o nome do titular definido, já é falsa
    expect(find([o, i], decisions, [t], null)).toHaveLength(1)
  })
})

describe('Robo: verificação do saldo', () => {
  it('depois de converter os movimentos do Robo, a Revolut Robo (parada e vazia) dá 0', () => {
    const roboFromNov = acc('robo', 'Revolut Robo', 'EUR', 'invest', START)
    const accs = ACCS.map(a => (a.id === 'robo' ? roboFromNov : a))
    const to1 = bt('r1', 'b-rev', '2026-11-03', -25, { bankCode: 'TRANSFER', description: 'To Robo portfolio' })
    const to2 = bt('r2', 'b-rev', '2026-11-17', -25, { bankCode: 'TRANSFER', description: 'To Robo portfolio' })
    const from = bt('r3', 'b-rev', '2026-11-25', 50, { bankCode: 'TOPUP', description: 'From Robo portfolio' })
    const txns = [
      txn(1, { amt: -25, accountId: 'rev', date: '2026-11-03' }), txn(2, { amt: -25, accountId: 'rev', date: '2026-11-17' }),
      txn(3, { txnType: 'income', amt: 50, accountId: 'rev', date: '2026-11-25' }),
    ]
    const decisions = [dec('r1', { transactionId: 1 }), dec('r2', { transactionId: 2 }), dec('r3', { transactionId: 3 })]
    const cs = findCorrections({ bankAccounts: BANK_ACCS, bankTxns: [to1, to2, from], decisions, txns, accs, rate: 0.95, ownRules: RULES, holderName: null })
    expect(cs).toHaveLength(3)
    expect(cs.every(c => c.kind === 'rule')).toBe(true)
    const r = apply(cs, txns, decisions)
    expect(computeAccountBalance(roboFromNov, r.txns, [])).toBe(0)
    expect(computeAccountBalance(REV, r.txns)).toBe(0)
    expect(counted(r.txns)).toHaveLength(0)
  })
})
