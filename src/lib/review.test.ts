import { describe, expect, it } from 'vitest'
import { Account, BankAccountLink, BankTxn, RecurringPayment, ReviewDecision, Transaction } from './types'
import { OwnAccountRule } from './bankRules'
import { PENDING_MAX_DAYS, ReviewInput, ReviewItem, ReviewState, TransferItem, acceptPayload, acceptableInBulk, buildReview, ignoreWarning, unreviewedOutflowByAccount } from './review'
import { computeAccountBalance, pendingOf } from './balance'
import { availableBalanceHistory } from './balanceHistory'
import { patrimonyHistory } from './patrimonyHistory'

// Nomes e valores fictícios.
const START = '2026-11-01'
const acc = (id: string, name: string, currency: 'EUR' | 'CHF' = 'EUR', type: Account['type'] = 'bank'): Account =>
  ({ id, name, currency, type, startingBalance: 0, startDate: START })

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

let seq = 0
function bt(bankAccountId: string, bookingDate: string, amount: number, p: Partial<BankTxn> = {}): BankTxn {
  const currency = bankAccountId === 'b-revchf' ? 'CHF' : 'EUR'
  return { id: p.id ?? `bt${++seq}`, bankAccountId, bookingDate, amount, currency, counterparty: null, description: null, bankCode: null, status: 'BOOK', ...p }
}
const topup = (date: string, amount: number, p: Partial<BankTxn> = {}) =>
  bt('b-rev', date, amount, { bankCode: 'TOPUP', description: 'Apple Pay Top-Up by *1234', ...p })
const walletLoad = (date: string, amount: number, desc = 'CAR WAL CRT DEB REVOL', p: Partial<BankTxn> = {}) =>
  bt('b-caixa', date, -amount, { description: desc, ...p })

function txn(id: number, p: Partial<Transaction>): Transaction {
  return { id, desc: 'x', cat: 'outros', amt: 0, date: START, currency: 'EUR', accountId: null, txnType: 'expense', ...p }
}
function decision(bankTransactionId: string, p: Partial<ReviewDecision> = {}): ReviewDecision {
  return { id: `d-${bankTransactionId}`, bankTransactionId, status: 'accepted', kind: 'new', transactionId: null, category: null, notes: null, decidedAt: '2026-11-02T10:00:00Z', ...p }
}

// Histórico já decidido: diz à caixa de onde saem e onde chegam os carregamentos.
const HIST_LOAD = walletLoad('2026-11-02', 10, 'CAR WAL REVOLUT 123', { id: 'hist-load' })
const HIST_TOP = topup('2026-11-01', 10, { id: 'hist-top' })
const HIST_DECISIONS = [decision('hist-load', { kind: 'transfer', transactionId: 900 }), decision('hist-top', { kind: 'transfer', transactionId: 900 })]
const HIST_TXN = txn(900, { txnType: 'transfer', amt: 10, toAmt: 10, accountId: 'caixa', toAccountId: 'rev', date: '2026-11-01' })

const RPA_RULE: OwnAccountRule = { id: 'r1', pattern: 'Fundos Monetários Flexíveis', accountId: 'rpa', bankAccountId: 'b-rev' }
const ROBO_RULE: OwnAccountRule = { id: 'r2', pattern: 'Robo portfolio', accountId: 'robo', bankAccountId: 'b-rev' }

function run(bankTxns: BankTxn[], p: Partial<ReviewInput> = {}) {
  return buildReview({
    bankAccounts: BANK_ACCS, bankTxns: [HIST_LOAD, HIST_TOP, ...bankTxns],
    decisions: [...HIST_DECISIONS, ...(p.decisions ?? [])],
    txns: [HIST_TXN, ...(p.txns ?? [])], accs: ACCS, recurring: [], rate: 0.95, today: '2026-11-20',
    ownRules: [RPA_RULE, ROBO_RULE], holderName: 'Joana Maria Silva', ...p,
    ...(p.decisions ? { decisions: [...HIST_DECISIONS, ...p.decisions] } : {}),
    ...(p.txns ? { txns: [HIST_TXN, ...p.txns] } : {}),
  })
}
const transfers = (items: ReviewItem[]) => items.filter((i): i is TransferItem => i.kind === 'transfer')
const accName = (id: string) => ACCS.find(a => a.id === id)?.name ?? id

// Simula o visto: cria a transação e as decisões, como review_accept.
function accept(item: ReviewItem, id: number): { txn: Transaction; decisions: ReviewDecision[] } {
  const p = acceptPayload(item, ACCS, 0.95)
  if (!p.txn) throw new Error('sem transação')
  return {
    txn: { ...p.txn, id } as Transaction,
    decisions: p.bankIds.map(b => decision(b, { kind: p.kind, transactionId: id })),
  }
}

describe('carregamentos Caixa → Revolut', () => {
  it('junta os dois lados no mesmo dia numa só transferência', () => {
    const r = run([topup('2026-11-10', 50, { id: 't' }), walletLoad('2026-11-10', 50, 'CAR WAL CRT DEB REVOL', { id: 'l' })])
    expect(r.items).toHaveLength(1)
    const t = transfers(r.items)[0]
    expect(t).toMatchObject({ source: 'topup', fromAccountId: 'caixa', toAccountId: 'rev', amount: 50, toAmount: 50, possible: false, sides: ['from', 'to'] })
    const p = acceptPayload(t, ACCS, 0.95)
    expect(p.bankIds.sort()).toEqual(['l', 't'])
    expect(p.txn).toMatchObject({ txnType: 'transfer', accountId: 'caixa', toAccountId: 'rev', amt: 50, toAmt: 50 })
  })

  it('junta com 5 dias de diferença e com o texto "CARREGAMENTO WALLET"', () => {
    const r = run([topup('2026-11-10', 80), walletLoad('2026-11-15', 80, 'CARREGAMENTO WALLET C')])
    expect(r.items).toHaveLength(1)
    expect(transfers(r.items)[0]).toMatchObject({ source: 'topup', date: '2026-11-10', sides: ['from', 'to'] })
  })

  it('aceita uma pequena comissão, mas não valores diferentes', () => {
    expect(transfers(run([topup('2026-11-10', 100), walletLoad('2026-11-11', 100.5)]).items)).toHaveLength(1)
    const r = run([topup('2026-11-18', 100), walletLoad('2026-11-19', 120)])
    expect(r.items.map(i => i.kind === 'transfer' ? i.sides : i.kind)).toEqual([['from'], ['to']])
  })

  it('só o lado da Revolut: propõe já a transferência e liga a Caixa quando chega', () => {
    const top = topup('2026-11-15', 40, { id: 't' })
    const r1 = run([top])
    const t = transfers(r1.items)[0]
    expect(t).toMatchObject({ source: 'topup', fromAccountId: 'caixa', toAccountId: 'rev', sides: ['to'] })
    const a = accept(t, 1)
    const load = walletLoad('2026-11-18', 40, 'CAR WAL REVOLUT 9', { id: 'l' })
    const r2 = run([top, load], { txns: [a.txn], decisions: a.decisions })
    expect(r2.items).toHaveLength(1)
    expect(r2.items[0]).toMatchObject({ kind: 'matched', key: 'l', txn: { id: 1 } })
  })

  it('só o lado da Caixa: propõe já a transferência e liga a Revolut quando chega', () => {
    const load = walletLoad('2026-11-12', 30, 'CAR WAL CRT DEB REVOL', { id: 'l' })
    const r1 = run([load])
    const t = transfers(r1.items)[0]
    expect(t).toMatchObject({ source: 'topup', fromAccountId: 'caixa', toAccountId: 'rev', sides: ['from'] })
    const a = accept(t, 2)
    const r2 = run([load, topup('2026-11-10', 30, { id: 't' })], { txns: [a.txn], decisions: a.decisions })
    expect(r2.items).toHaveLength(1)
    expect(r2.items[0]).toMatchObject({ kind: 'matched', key: 't', txn: { id: 2 } })
  })

  it('uma transferência já ligada aos dois lados não volta a ser usada', () => {
    // HIST_TXN (900) já tem os dois lados; um carregamento igual novo não lhe liga.
    const r = run([walletLoad('2026-11-02', 10, 'CAR WAL REVOLUT 7', { id: 'l2' })])
    expect(transfers(r.items)[0]).toMatchObject({ key: 'l2', txn: null, sides: ['from'] })
  })

  it('TOPUP sem par há mais de 7 dias fica como receita a rever', () => {
    const r = run([topup('2026-11-05', 25)])
    expect(r.items).toHaveLength(1)
    expect(r.items[0]).toMatchObject({ kind: 'new', amount: 25 })
  })

  it('TOPUP de terceiros continua receita', () => {
    const r = run([topup('2026-11-15', 300, { description: 'SHOPIFY Payment from Stripe', counterparty: 'STRIPE' })])
    expect(r.items[0]).toMatchObject({ kind: 'new', amount: 300 })
  })
})

describe('contas próprias não ligadas (regras)', () => {
  it('depósito nos fundos flexíveis: Revolut EUR → Revolut RPA, e os dois saldos mudam', () => {
    const dep = bt('b-rev', '2026-11-10', -200, { bankCode: 'TRANSFER', description: 'To Fundos Monetários Flexíveis' })
    const r = run([dep])
    const t = transfers(r.items)[0]
    expect(t).toMatchObject({ source: 'rule', fromAccountId: 'rev', toAccountId: 'rpa', amount: 200, toAmount: 200, sides: ['from'] })
    const { txn: created } = accept(t, 3)
    expect(computeAccountBalance(RPA, [created])).toBe(200)
    expect(computeAccountBalance(REV, [created])).toBe(-200)
  })

  it('levantamento dos fundos (inclui resgate automático): Revolut RPA → Revolut EUR', () => {
    const r = run([bt('b-rev', '2026-11-10', 35.5, { bankCode: 'TRANSFER', description: 'Sent from Revolut From Fundos Monetarios Flexiveis' })])
    expect(transfers(r.items)[0]).toMatchObject({ source: 'rule', fromAccountId: 'rpa', toAccountId: 'rev', amount: 35.5, sides: ['to'] })
  })

  it('Robo portfolio: To e From', () => {
    const r = run([
      bt('b-rev', '2026-11-10', -60, { bankCode: 'TRANSFER', description: 'To Robo portfolio' }),
      bt('b-rev', '2026-11-11', 20, { bankCode: 'TOPUP', description: 'From Robo portfolio' }),
    ])
    expect(transfers(r.items).map(t => `${t.fromAccountId}>${t.toAccountId}`).sort()).toEqual(['rev>robo', 'robo>rev'])
  })

  it('uma transferência para o RPA já registada à mão fica "já registada" (não duplica)', () => {
    const dep = bt('b-rev', '2026-11-10', -200, { bankCode: 'TRANSFER', description: 'To Fundos Monetários Flexíveis' })
    const manual = txn(11, { txnType: 'transfer', amt: 200, toAmt: 200, accountId: 'rev', toAccountId: 'rpa', date: '2026-11-09' })
    const t = transfers(run([dep], { txns: [manual] }).items)[0]
    expect(t).toMatchObject({ source: 'rule', txn: { id: 11 } })
    expect(acceptPayload(t, ACCS, 0.95)).toMatchObject({ transactionId: 11, txn: null })
  })

  it('uma regra sem conta do banco aplica-se a todas; com conta, só a essa', () => {
    const anyBank: OwnAccountRule = { id: 'r3', pattern: 'POUPANCA AUTOMATICA', accountId: 'rpa', bankAccountId: null }
    const r = run([bt('b-caixa', '2026-11-10', -30, { description: 'TRF POUPANÇA AUTOMÁTICA' })], { ownRules: [anyBank] })
    expect(transfers(r.items)[0]).toMatchObject({ source: 'rule', fromAccountId: 'caixa', toAccountId: 'rpa' })
    const r2 = run([bt('b-caixa', '2026-11-10', -30, { description: 'To Fundos Monetários Flexíveis' })])
    expect(r2.items[0].kind).toBe('new')   // a regra do RPA é só da conta Revolut EUR
  })

  it('um movimento que não bate em nenhuma regra fica como movimento novo', () => {
    const r = run([bt('b-rev', '2026-11-10', -12.99, { bankCode: 'CARD_PAYMENT', counterparty: 'Livraria Central' })])
    expect(r.items).toHaveLength(1)
    expect(r.items[0]).toMatchObject({ kind: 'new', title: 'Livraria Central' })
  })
})

describe('transferências entre contas ligadas (regra apertada)', () => {
  it('Revolut → Caixa em nome do titular é junta sozinha', () => {
    const r = run([
      bt('b-rev', '2026-11-10', -500, { bankCode: 'TRANSFER', counterparty: 'JOANA MARIA SILVA', description: 'Sent from Revolut To JOANA MARIA SILVA' }),
      bt('b-caixa', '2026-11-11', 500, { description: 'TFI JOANA MARIA SILVA' }),
    ])
    expect(r.items).toHaveLength(1)
    expect(transfers(r.items)[0]).toMatchObject({ source: 'pair', possible: false, fromAccountId: 'rev', toAccountId: 'caixa' })
  })

  it('Caixa → Revolut por TRF (chega à Revolut como TOPUP "Payment from") é junta', () => {
    const r = run([
      bt('b-caixa', '2026-11-10', -250, { description: 'TRF JOANA MARIA SIL' }),
      bt('b-rev', '2026-11-10', 250, { bankCode: 'TOPUP', counterparty: 'JOANA MARIA SILVA', description: 'TRF Caixadirecta Payment from Joana Maria Silva' }),
    ])
    expect(transfers(r.items)[0]).toMatchObject({ source: 'pair', possible: false, fromAccountId: 'caixa', toAccountId: 'rev' })
  })

  it('aceita a forma abreviada do nome (uma de várias linhas)', () => {
    const r = run([
      bt('b-caixa', '2026-11-10', -250, { description: 'TRF J M SILVA' }),
      bt('b-rev', '2026-11-10', 250, { bankCode: 'TOPUP', description: 'Payment from J. M. Silva' }),
    ], { holderName: 'Joana Maria Silva\nJ M Silva' })
    expect(transfers(r.items)[0]).toMatchObject({ source: 'pair', possible: false })
    const r2 = run([
      bt('b-caixa', '2026-11-10', -250, { description: 'TRF J M SILVA' }),
      bt('b-rev', '2026-11-10', 250, { bankCode: 'TOPUP', description: 'Payment from J. M. Silva' }),
    ], { holderName: 'Joana Maria Silva' })
    expect(transfers(r2.items)[0]).toMatchObject({ possible: true })
  })

  it('TRF/TRANSFER sem o nome do titular fica "Possível transferência", fora de Aceitar todas', () => {
    const r = run([
      bt('b-rev', '2026-11-10', -75, { bankCode: 'TRANSFER', counterparty: 'Rui Costa', description: 'To Rui C' }),
      bt('b-caixa', '2026-11-11', 75, { description: 'TFI ANA LOPES FERREIRA' }),
    ])
    expect(transfers(r.items)[0]).toMatchObject({ possible: true, title: 'Possível transferência' })
    expect(acceptableInBulk(r.items)).toHaveLength(0)
  })

  it('"Não é transferência" separa o par em dois movimentos novos', () => {
    const out = bt('b-rev', '2026-11-10', -75, { bankCode: 'TRANSFER', description: 'To Rui C', id: 'o' })
    const inn = bt('b-caixa', '2026-11-11', 75, { description: 'TFI ANA LOPES FERREIRA', id: 'i' })
    const r = run([out, inn], { rejectedPairs: ['o+i'] })
    expect(r.items.map(i => i.kind)).toEqual(['new', 'new'])
  })

  it('pagamentos a terceiros em moedas diferentes não são juntos (caso de novembro)', () => {
    const r = run([
      bt('b-revchf', '2026-11-10', -95, { bankCode: 'TRANSFER', counterparty: 'Rui Costa', description: 'To Rui C' }),
      bt('b-rev', '2026-11-10', 100, { bankCode: 'TRANSFER', counterparty: 'Ana Lopes', description: 'From Ana L' }),
    ])
    expect(r.items.map(i => i.kind)).toEqual(['new', 'new'])
  })

  it('depósito nos fundos não é junto com uma entrada de terceiro na Caixa (caso de novembro)', () => {
    const r = run([
      bt('b-rev', '2026-11-10', -150, { bankCode: 'TRANSFER', description: 'To Fundos Monetários Flexíveis' }),
      bt('b-caixa', '2026-11-11', 150, { description: 'TFI ANA LOPES FERREIRA' }),
    ])
    expect(r.items.find(i => i.kind === 'transfer')).toMatchObject({ source: 'rule', toAccountId: 'rpa' })
    expect(r.items.find(i => i.kind === 'new')).toMatchObject({ amount: 150, accountId: 'caixa' })
  })

  it('compras com cartão nunca são juntas como transferência', () => {
    const r = run([
      bt('b-rev', '2026-11-10', -40, { bankCode: 'CARD_PAYMENT', counterparty: 'Loja' }),
      bt('b-caixa', '2026-11-10', 40, { description: 'TFI JOANA MARIA SILVA' }),
    ])
    expect(r.items.map(i => i.kind)).toEqual(['new', 'new'])
  })

  it('câmbio EUR → CHF continua a ser junto', () => {
    const r = run([
      bt('b-rev', '2026-11-10', -100, { bankCode: 'EXCHANGE', description: 'Exchanged to CHF' }),
      bt('b-revchf', '2026-11-10', 95, { bankCode: 'EXCHANGE', description: 'Exchanged from EUR' }),
    ])
    expect(transfers(r.items)[0]).toMatchObject({ possible: false, fromAccountId: 'rev', toAccountId: 'revchf' })
  })
})

describe('B — aviso ao ignorar', () => {
  it('avisa quando o movimento criaria uma transação', () => {
    const r = run([bt('b-rev', '2026-11-10', -9, { bankCode: 'CARD_PAYMENT', counterparty: 'Café' })])
    expect(ignoreWarning(r.items[0], accName)).toContain('«Revolut EUR»')
  })

  it('numa transferência com os dois lados nomeia as duas contas', () => {
    const r = run([topup('2026-11-10', 50), walletLoad('2026-11-10', 50)])
    const w = ignoreWarning(r.items[0], accName)
    expect(w).toContain('«Caixa»')
    expect(w).toContain('«Revolut EUR»')
  })

  it('não avisa quando liga a uma transação que já existe', () => {
    const r = run([bt('b-rev', '2026-11-10', -9, { bankCode: 'CARD_PAYMENT', counterparty: 'Café' })],
      { txns: [txn(5, { amt: -9, accountId: 'rev', date: '2026-11-10' })] })
    expect(r.items[0].kind).toBe('matched')
    expect(ignoreWarning(r.items[0], accName)).toBeNull()
  })
})

describe('C — ignorados em grupo', () => {
  it('os dois lados ignorados juntos ficam num só grupo; ignorados à parte, separados', () => {
    const a = topup('2026-11-10', 50, { id: 'a' })
    const b = walletLoad('2026-11-10', 50, 'CAR WAL REVOLUT 1', { id: 'b' })
    const c = bt('b-rev', '2026-11-12', -5, { bankCode: 'CARD_PAYMENT', id: 'c' })
    const at = '2026-11-13T09:00:00.123Z'
    const r = run([a, b, c], {
      decisions: [
        decision('a', { status: 'ignored', kind: null, decidedAt: at }),
        decision('b', { status: 'ignored', kind: null, decidedAt: at }),
        decision('c', { status: 'ignored', kind: null, decidedAt: '2026-11-14T09:00:00Z' }),
      ],
    })
    expect(r.ignored).toHaveLength(2)
    const pair = r.ignored.find(i => i.bank.length === 2)!
    expect(pair.bank.map(x => x.id).sort()).toEqual(['a', 'b'])
  })
})

describe('D — pendentes', () => {
  it('ficam à parte, sem visto, e não são juntos com nada', () => {
    const p = topup('2026-11-15', 20, { status: 'PDNG', id: 'p' })
    const r = run([p, walletLoad('2026-11-16', 20, 'CAR WAL REVOLUT 2', { id: 'l' })])
    expect(r.pending.map(x => x.key)).toEqual(['p'])
    expect(r.items.flatMap(i => i.bank.map(x => x.id))).not.toContain('p')
  })

  it('quando passa a lançado entra na caixa com o valor novo', () => {
    const r = run([topup('2026-11-15', 21.5, { status: 'BOOK', id: 'p' }), walletLoad('2026-11-16', 21.5, 'CAR WAL REVOLUT 2')])
    expect(r.pending).toHaveLength(0)
    expect(transfers(r.items)[0]).toMatchObject({ toAmount: 21.5, sides: ['from', 'to'] })
  })
})

describe('F — "já registada" só com o mesmo tipo', () => {
  const card = () => bt('b-caixa', '2026-11-10', -20, { description: 'COMPRA CONTINENTE' })

  it('uma despesa do banco liga a uma despesa da app', () => {
    const r = run([card()], { txns: [txn(7, { amt: -20, accountId: 'caixa', date: '2026-11-10' })] })
    expect(r.items[0]).toMatchObject({ kind: 'matched', txn: { id: 7 } })
  })

  it('uma compra não liga a uma transferência da app com o mesmo efeito', () => {
    const r = run([card()], { txns: [txn(8, { txnType: 'transfer', amt: 20, accountId: 'caixa', toAccountId: 'rpa', date: '2026-11-10' })] })
    expect(r.items[0].kind).toBe('new')
  })

  it('uma receita do banco não liga a um ajuste nem a uma despesa', () => {
    const r = run([bt('b-caixa', '2026-11-10', 20, { description: 'DEPOSITO' })],
      { txns: [txn(9, { txnType: 'adjustment', amt: 20, accountId: 'caixa', date: '2026-11-10' })] })
    expect(r.items[0].kind).toBe('new')
  })

  it('um movimento TRF pode ligar a uma transferência registada à mão', () => {
    const r = run([bt('b-caixa', '2026-11-10', -20, { description: 'TRF PARA POUPANCA' })],
      { txns: [txn(10, { txnType: 'transfer', amt: 20, accountId: 'caixa', toAccountId: 'rpa', date: '2026-11-10' })] })
    expect(r.items[0]).toMatchObject({ kind: 'matched', txn: { id: 10 } })
  })
})

describe('pagamentos recorrentes cobrados noutra conta do mesmo banco', () => {
  // Recorrente em EUR na Revolut EUR; a Revolut cobra na CHF quando a EUR
  // não tem saldo. Câmbio dos testes: 1 EUR = 0,95 CHF → €27 = CHF 25,65.
  const SUB: RecurringPayment = {
    id: 'rec-loja', name: 'Loja online', amt: 27, currency: 'EUR', cat: 'ecom', frequency: 'monthly',
    day: 4, month: null, icon: 'x', color: '#000', active: true, defaultAccountId: 'rev',
  }
  const charge = (amount: number, bankAccountId = 'b-revchf') =>
    bt(bankAccountId, '2026-11-04', amount, { bankCode: 'CARD_PAYMENT', description: 'Shopify* 123' })

  it('aceita a cobrança na Revolut CHF com o valor convertido dentro de 5%', () => {
    const r = run([charge(-25.2, 'b-revchf')], { recurring: [SUB] })
    expect(r.items).toHaveLength(1)
    const it0 = r.items[0]
    expect(it0).toMatchObject({ kind: 'recurring', accountId: 'revchf', dueDate: '2026-11-04', payment: { id: 'rec-loja' } })
    const p = acceptPayload(it0, ACCS, 0.95)
    expect(p.txn).toMatchObject({ amt: -25.2, currency: 'CHF', accountId: 'revchf', recurringId: 'rec-loja', date: '2026-11-04', txnType: 'expense' })
  })

  it('fora da margem de 5% fica como movimento novo', () => {
    expect(run([charge(-24.2)], { recurring: [SUB] }).items[0].kind).toBe('new')   // −5,7%
    expect(run([charge(-27.1)], { recurring: [SUB] }).items[0].kind).toBe('new')   // +5,7%
  })

  it('não aceita cobranças noutro banco', () => {
    expect(run([charge(-27, 'b-caixa')], { recurring: [SUB] }).items[0].kind).toBe('new')
  })

  it('na própria conta continua a valer, sem conversão', () => {
    expect(run([charge(-27, 'b-rev')], { recurring: [SUB] }).items[0]).toMatchObject({ kind: 'recurring', accountId: 'rev' })
  })

  it('já marcado como pago na Revolut EUR: a cobrança em CHF não é "já registada"', () => {
    const paidByHand = txn(50, { amt: -27, accountId: 'rev', recurringId: 'rec-loja', date: '2026-11-04' })
    const r = run([charge(-25.2)], { recurring: [SUB], txns: [paidByHand] })
    expect(r.items[0].kind).toBe('new')
  })
})

describe('saídas do banco sem visto no saldo (pendentes e lançadas)', () => {
  // A conta Revolut CHF parte de 0 (START); o "dia de hoje" dos testes é 2026-11-20.
  const TODAY = '2026-11-20'
  const out = (r: ReviewState) => unreviewedOutflowByAccount(r, BANK_ACCS, TODAY)
  // Saldo mostrado = saldo das transações da app + saídas sem visto.
  const shown = (a: Account, r: ReviewState, txns: Transaction[]) => computeAccountBalance(a, [HIST_TXN, ...txns]) + pendingOf(out(r), a.id)
  const card = (amount: number, p: Partial<BankTxn> = {}) =>
    bt('b-revchf', '2026-11-18', amount, { id: 'c1', bankCode: 'CARD_PAYMENT', counterparty: 'Loja', ...p })

  it('pendente de saída conta logo no saldo da conta', () => {
    const r = run([card(-12.5, { status: 'PDNG' })])
    expect(r.pending.map(p => p.key)).toEqual(['c1'])
    expect(out(r).get('revchf')).toBe(-12.5)
    expect(shown(REVCHF, r, [])).toBeCloseTo(-12.5)
  })

  it('pendente de entrada não conta', () => {
    const r = run([card(30, { status: 'PDNG' })])
    expect(r.pending).toHaveLength(1)
    expect(out(r).has('revchf')).toBe(false)
  })

  it('A — pendente já registado à mão (mesma conta, mesmo valor, até 3 dias) não conta outra vez', () => {
    const manual = txn(10, { amt: -12.5, currency: 'CHF', accountId: 'revchf', date: '2026-11-17' })
    const r = run([card(-12.5, { status: 'PDNG' })], { txns: [manual] })
    expect(r.pending[0].registered).toBe(true)
    expect(out(r).has('revchf')).toBe(false)
    expect(shown(REVCHF, r, [manual])).toBeCloseTo(-12.5)
  })

  it('A — com 4 dias de diferença, ou outro valor, já não é o mesmo', () => {
    const far = txn(11, { amt: -12.5, currency: 'CHF', accountId: 'revchf', date: '2026-11-14' })
    expect(out(run([card(-12.5, { status: 'PDNG' })], { txns: [far] })).get('revchf')).toBe(-12.5)
    const other = txn(12, { amt: -12, currency: 'CHF', accountId: 'revchf', date: '2026-11-18' })
    expect(out(run([card(-12.5, { status: 'PDNG' })], { txns: [other] })).get('revchf')).toBe(-12.5)
  })

  it(`pendente com mais de ${PENDING_MAX_DAYS} dias (órfão) não conta; com ${PENDING_MAX_DAYS} ainda conta`, () => {
    expect(out(run([card(-5, { status: 'PDNG', bookingDate: '2026-11-09' })])).has('revchf')).toBe(false)
    expect(out(run([card(-5, { status: 'PDNG', bookingDate: '2026-11-10' })])).get('revchf')).toBe(-5)
  })

  it('mudança de valor com a mesma referência: o saldo acompanha', () => {
    expect(out(run([card(-13.1, { status: 'PDNG' })])).get('revchf')).toBe(-13.1)
  })

  it('cancelado (CNCL) ou apagado pelo banco: deixa de contar', () => {
    expect(out(run([card(-12.5, { status: 'CNCL' })])).has('revchf')).toBe(false)
    expect(out(run([])).has('revchf')).toBe(false)
  })

  it('B — lançado e ainda sem visto continua a descontar', () => {
    const r = run([card(-12.5, { status: 'BOOK' })])
    expect(r.pending).toHaveLength(0)
    expect(r.items[0]).toMatchObject({ kind: 'new', amount: -12.5 })
    expect(out(r).get('revchf')).toBe(-12.5)
  })

  it('B — pendente → lançado → visto: o saldo mostrado fica igual e nunca conta duas vezes', () => {
    const pend = run([card(-12.5, { status: 'PDNG' })])
    const booked = run([card(-12.5, { status: 'BOOK' })])
    const { txn: t, decisions } = accept(booked.items[0], 50)
    const done = run([card(-12.5, { status: 'BOOK' })], { txns: [t], decisions })
    expect(done.items).toHaveLength(0)
    expect(out(done).has('revchf')).toBe(false)
    expect(shown(REVCHF, pend, [])).toBeCloseTo(-12.5)
    expect(shown(REVCHF, booked, [])).toBeCloseTo(-12.5)
    expect(shown(REVCHF, done, [t])).toBeCloseTo(-12.5)
  })

  it('B — entrada lançada só conta depois do visto', () => {
    const booked = run([card(40, { status: 'BOOK' })])
    expect(out(booked).has('revchf')).toBe(false)
    expect(shown(REVCHF, booked, [])).toBeCloseTo(0)
    const { txn: t, decisions } = accept(booked.items[0], 51)
    expect(shown(REVCHF, run([card(40, { status: 'BOOK' })], { txns: [t], decisions }), [t])).toBeCloseTo(40)
  })

  it('B — "já registada" não desconta outra vez (a transação da app já conta)', () => {
    const manual = txn(13, { amt: -12.5, currency: 'CHF', accountId: 'revchf', date: '2026-11-18' })
    const r = run([card(-12.5, { status: 'BOOK' })], { txns: [manual] })
    expect(r.items[0].kind).toBe('matched')
    expect(out(r).has('revchf')).toBe(false)
  })

  it('B — ignorar tira a saída do saldo', () => {
    const r = run([card(-12.5, { status: 'BOOK' })], { decisions: [decision('c1', { status: 'ignored', kind: null })] })
    expect(out(r).has('revchf')).toBe(false)
  })

  it('B — transferência entre contas próprias sem visto: só a saída desconta, na conta de origem', () => {
    const r = run([walletLoad('2026-11-15', 20, 'CAR WAL REVOLUT 9'), topup('2026-11-15', 20)])
    expect(transfers(r.items)).toHaveLength(1)
    const m = out(r)
    expect(m.get('caixa')).toBe(-20)
    expect(m.has('rev')).toBe(false)
  })

  it('recorrente cobrado noutra conta do mesmo banco desconta na conta que pagou', () => {
    const SUB: RecurringPayment = {
      id: 'rec-x', name: 'Loja', amt: 27, currency: 'EUR', cat: 'ecom', frequency: 'monthly',
      day: 18, month: null, icon: 'x', color: '#000', active: true, defaultAccountId: 'rev',
    }
    const r = run([card(-25.65, { status: 'BOOK' })], { recurring: [SUB] })
    expect(r.items[0].kind).toBe('recurring')
    expect(out(r).get('revchf')).toBe(-25.65)
    expect(out(r).has('rev')).toBe(false)
  })

  it('conta do banco sem associação não conta', () => {
    const r = run([bt('b-solta', '2026-11-18', -9, { status: 'PDNG' })])
    expect(out(r).size).toBe(0)
  })

  it('várias moedas: cada conta na sua moeda; o total do gráfico só muda no ponto de hoje (C)', () => {
    const r = run([card(-19, { status: 'PDNG' }), bt('b-rev', '2026-11-19', -10, { id: 'e1', status: 'PDNG', bankCode: 'CARD_PAYMENT' })])
    const m = out(r)
    expect(m.get('revchf')).toBe(-19)
    expect(m.get('rev')).toBe(-10)
    const accs = [REV, REVCHF]
    const without = availableBalanceHistory(accs, [], 'EUR', 0.95, '1M', TODAY)
    const withP = availableBalanceHistory(accs, [], 'EUR', 0.95, '1M', TODAY, m)
    // 1 EUR = 0,95 CHF → CHF 19 = € 20
    expect(withP[withP.length - 1].value).toBeCloseTo(without[without.length - 1].value - 30)
    expect(withP.slice(0, -1)).toEqual(without.slice(0, -1))
  })

  it('Património: só o ponto de hoje inclui as saídas sem visto (C)', () => {
    const m = out(run([card(-19, { status: 'PDNG' })]))
    const input = {
      accs: [REVCHF], txns: [], positions: [], positionHistory: [], assets: [], assetHistory: [],
      displayCurrency: 'CHF' as const, rateInfo: { rate: 0.95, date: TODAY, source: 'fresh' as const },
    }
    const a = patrimonyHistory(input, '1M', TODAY).disponivel
    const b = patrimonyHistory({ ...input, pendingByAccount: m }, '1M', TODAY).disponivel
    expect(b[b.length - 1].value).toBeCloseTo(a[a.length - 1].value - 19)
    expect(b.slice(0, -1)).toEqual(a.slice(0, -1))
  })

  it('sem saídas por rever, o saldo é o de sempre', () => {
    const r = run([])
    expect(out(r).size).toBe(0)
    expect(shown(REVCHF, r, [])).toBe(computeAccountBalance(REVCHF, [HIST_TXN]))
  })
})
