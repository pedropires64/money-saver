import { Account, BankAccountLink, BankTxn, Currency, RecurringPayment, ReviewDecision, Transaction, TxnType } from './types'
import { convert, round2 } from './currency'
import { isDueOn } from './recurring'
import {
  OwnAccountRule, holderForms, isCardTopup, isExchange, isPending, isTransferLike, isWalletLoad, matchOwnRule, mentionsHolder,
} from './bankRules'

// Caixa de revisão dos movimentos do banco — cálculo puro, no browser, a
// partir dos factos do banco, das decisões já tomadas e das transações da
// app. Nada aqui grava; aceitar é feito por review_accept (ver db.ts).
//
// Ordem de emparelhamento (cada movimento do banco e cada transação da app
// só são usados uma vez):
//   A. regras "conta própria não ligada" (ex. fundos flexíveis → Revolut RPA):
//      transferência entre a conta do banco e a conta manual;
//   B. carregamentos (Caixa → Revolut com cartão): junta os dois lados até 7
//      dias; só com um lado propõe logo a transferência (ou liga-o a uma
//      transferência já registada); um carregamento sem par há mais de 7
//      dias fica como receita a rever;
//   1. transferências entre contas próprias ligadas — só entre movimentos com
//      aspeto de transferência; sem o nome do titular (nem câmbio) ficam como
//      "Possível transferência", que "Aceitar todas" não aceita;
//   2. "já registada" — transação da app do mesmo tipo, na mesma conta, mesmo
//      valor e moeda, até 3 dias;
//   3. pagamento recorrente vencido — mesma conta, até 5% e 5 dias da data
//      prevista (se essa ocorrência já estiver paga, é "já registada");
//   4. movimento novo.
// Movimentos pendentes (PDNG) ficam à parte, sem visto, até serem lançados.

const MATCH_DAYS = 3
const TOPUP_DAYS = 7
const RECURRING_DAYS = 5
const RECURRING_TOLERANCE = 0.05
const FX_TOLERANCE = 0.03
const FEE_TOLERANCE = 0.01   // carregamento: diferença aceite (comissão)
const EPS = 0.005
const EXCLUDED_STATUS = new Set(['CNCL', 'RJCT'])

export type TransferSource = 'pair' | 'topup' | 'rule'

export type ReviewItem =
  | { kind: 'new'; key: string; bank: BankTxn[]; accountId: string; date: string; amount: number; currency: Currency; title: string; suggestedCat: string }
  | { kind: 'matched'; key: string; bank: BankTxn[]; accountId: string; date: string; amount: number; currency: Currency; title: string; txn: Transaction; recurringName: string | null }
  | { kind: 'recurring'; key: string; bank: BankTxn[]; accountId: string; date: string; amount: number; currency: Currency; title: string; payment: RecurringPayment; dueDate: string }
  | {
    kind: 'transfer'; key: string; bank: BankTxn[]; date: string; title: string
    fromAccountId: string; toAccountId: string; amount: number; currency: Currency; toAmount: number; toCurrency: Currency
    txn: Transaction | null
    source: TransferSource
    // sem o nome do titular nem câmbio: pede confirmação (fora de "Aceitar todas")
    possible: boolean
    // lados com movimento do banco nesta linha (o outro pode ainda não ter
    // chegado, ou ser uma conta manual)
    sides: Array<'from' | 'to'>
  }

export type TransferItem = Extract<ReviewItem, { kind: 'transfer' }>

// registered: já há uma transação da app que corresponde a este pendente
// (mesma conta, mesmo valor, até 3 dias) — registado à mão, não conta outra vez.
export interface PendingItem { key: string; bank: BankTxn; accountId: string; date: string; amount: number; currency: Currency; title: string; registered: boolean }

// Movimentos ignorados juntos (ex. os dois lados de uma transferência) ficam
// num só grupo: "Desfazer" devolve-os todos.
export interface IgnoredItem { key: string; bank: BankTxn[]; accountIds: Array<string | null>; date: string; title: string }

export interface ReviewState {
  items: ReviewItem[]
  pending: PendingItem[]
  ignored: IgnoredItem[]
  // movimentos por decidir em contas do banco por associar (ou numa moeda
  // diferente da conta da app associada) — ficam fora da caixa
  unmapped: number
}

export interface ReviewInput {
  bankAccounts: BankAccountLink[]
  bankTxns: BankTxn[]
  decisions: ReviewDecision[]
  txns: Transaction[]
  accs: Account[]
  recurring: RecurringPayment[]
  rate: number      // 1 EUR = rate CHF
  today: string     // YYYY-MM-DD
  ownRules?: OwnAccountRule[]
  // formas do nome do titular, uma por linha
  holderName?: string | null
  // pares marcados "Não é transferência" (chave `${saída}+${entrada}`)
  rejectedPairs?: string[]
}

function dayNum(d: string): number {
  return Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 86400000
}
function daysBetween(a: string, b: string): number {
  return Math.abs(dayNum(a) - dayNum(b))
}
function addDaysStr(d: string, n: number): string {
  return new Date((dayNum(d) + n) * 86400000).toISOString().slice(0, 10)
}

export function bankTitle(b: BankTxn): string {
  return b.counterparty || b.description || 'Movimento do banco'
}

// Chave do comerciante para lembrar a última categoria: minúsculas, sem
// números (referências, datas, n.º de loja) nem espaços repetidos.
export function merchantKey(b: BankTxn): string {
  return bankTitle(b).toLowerCase().replace(/[0-9]+/g, ' ').replace(/[^\p{L} ]+/gu, ' ').replace(/\s+/g, ' ').trim()
}

// Efeito de uma transação da app no saldo de uma conta (na moeda da conta);
// null se não lhe mexe.
function effectOn(t: Transaction, accountId: string): number | null {
  if (t.txnType === 'transfer') {
    let v = 0
    let hit = false
    if (t.accountId === accountId) { v -= t.amt; hit = true }
    if (t.toAccountId === accountId) { v += t.toAmt ?? t.amt; hit = true }
    return hit ? v : null
  }
  if (t.accountId !== accountId || t.txnType === 'adjustment') return null
  return t.accountAmt ?? t.amt
}

// Tipos de transação da app a que um movimento pode ser ligado como "já
// registada": despesa com despesa, receita com receita; um movimento com
// aspeto de transferência (ou carregamento) também com uma transferência.
export function allowedMatchTypes(b: BankTxn): TxnType[] {
  const own: TxnType = b.amount < 0 ? 'expense' : 'income'
  return isTransferLike(b) || isCardTopup(b) || isWalletLoad(b) ? [own, 'transfer'] : [own]
}

type Elig = { b: BankTxn; acc: Account }

export function buildReview(input: ReviewInput): ReviewState {
  const { bankAccounts, bankTxns, decisions, txns, accs, recurring, rate, today } = input
  const ownRules = input.ownRules ?? []
  const holder = holderForms(input.holderName)
  const rejected = new Set(input.rejectedPairs ?? [])
  const accById = new Map(accs.map(a => [a.id, a]))
  const bankAccById = new Map(bankAccounts.map(b => [b.id, b]))
  const decided = new Set(decisions.map(d => d.bankTransactionId))
  const bankById = new Map(bankTxns.map(b => [b.id, b]))
  const minStart = accs.reduce((m, a) => (a.startDate < m ? a.startDate : m), '9999-12-31')
  const appAccOf = (b: BankTxn): Account | undefined => {
    const link = bankAccById.get(b.bankAccountId)
    return link?.accountId ? accById.get(link.accountId) : undefined
  }

  // Movimentos por decidir que entram na caixa, já com a conta da app.
  const eligible: Elig[] = []
  const pending: PendingItem[] = []
  let unmapped = 0
  for (const b of bankTxns) {
    if (decided.has(b.id) || (b.status && EXCLUDED_STATUS.has(b.status))) continue
    const acc = appAccOf(b)
    if (!acc || acc.currency !== b.currency) {
      if (b.bookingDate >= minStart) unmapped++
      continue
    }
    if (b.bookingDate < acc.startDate) continue
    if (isPending(b)) {
      pending.push({ key: b.id, bank: b, accountId: acc.id, date: b.bookingDate, amount: b.amount, currency: acc.currency, title: bankTitle(b), registered: false })
      continue
    }
    eligible.push({ b, acc })
  }
  eligible.sort((x, y) => (x.b.bookingDate < y.b.bookingDate ? -1 : x.b.bookingDate > y.b.bookingDate ? 1 : 0))
  pending.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0))

  // Transações já ligadas a movimentos do banco: conta da app de cada lado.
  // Uma despesa/receita só tem um lado; uma transferência tem dois — o
  // segundo lado ainda pode ser ligado ("já registada").
  const linkedSides = new Map<number, string[]>()
  for (const d of decisions) {
    if (d.transactionId === null) continue
    const b = bankById.get(d.bankTransactionId)
    const side = (b && appAccOf(b)?.id) ?? '?'
    linkedSides.set(d.transactionId, [...(linkedSides.get(d.transactionId) ?? []), side])
  }
  const usedTxn = new Set<number>()   // usadas nesta construção
  // Livre para ligar um movimento da conta accountId (null = sem nenhuma ligação).
  function txnFree(t: Transaction, accountId: string | null): boolean {
    if (usedTxn.has(t.id)) return false
    const sides = linkedSides.get(t.id)
    if (!sides) return true
    return accountId !== null && t.txnType === 'transfer' && sides.length < 2 && !sides.includes(accountId)
  }

  const items: ReviewItem[] = []
  const usedBank = new Set<string>()
  const appTxns = txns.filter(t => t.id >= 0)   // nunca ligar a uma gravação otimista

  const toCur = (amount: number, from: Account, to: Account) =>
    round2(from.currency === to.currency ? amount : convert(amount, from.currency, to.currency, rate))

  // Transferência já registada à mão entre as mesmas contas?
  function manualTransfer(fromId: string, toId: string, sent: number, received: number, date: string, days: number, tol: number): Transaction | null {
    const m = appTxns
      .filter(t => t.txnType === 'transfer' && txnFree(t, null) && t.accountId === fromId && t.toAccountId === toId
        && Math.abs(t.amt - sent) <= Math.max(EPS, sent * tol) && daysBetween(t.date, date) <= days
        && Math.abs((t.toAmt ?? t.amt) - received) <= Math.max(EPS, received * Math.max(tol, FX_TOLERANCE)))
      .sort((a, b) => daysBetween(a.date, date) - daysBetween(b.date, date))[0] ?? null
    if (m) usedTxn.add(m.id)
    return m
  }

  function pushTransfer(
    bank: BankTxn[], date: string, title: string, from: Account, to: Account, amount: number, toAmount: number,
    source: TransferSource, possible: boolean, sides: Array<'from' | 'to'>, txn: Transaction | null,
  ) {
    for (const b of bank) usedBank.add(b.id)
    items.push({
      kind: 'transfer', key: bank.map(b => b.id).join('+'), bank, date, title,
      fromAccountId: from.id, toAccountId: to.id, amount: round2(amount), currency: from.currency,
      toAmount: round2(toAmount), toCurrency: to.currency, txn, source, possible, sides,
    })
  }

  function pushMatched(e: Elig, t: Transaction) {
    usedBank.add(e.b.id)
    usedTxn.add(t.id)
    items.push({
      kind: 'matched', key: e.b.id, bank: [e.b], accountId: e.acc.id, date: e.b.bookingDate, amount: e.b.amount,
      currency: e.acc.currency, title: bankTitle(e.b), txn: t, recurringName: null,
    })
  }

  // A. Regras "conta própria não ligada".
  for (const e of eligible) {
    if (usedBank.has(e.b.id)) continue
    const rule = matchOwnRule(e.b, ownRules)
    const other = rule ? accById.get(rule.accountId) : undefined
    if (!other || other.id === e.acc.id) continue
    const abs = Math.abs(e.b.amount)
    const otherAmt = toCur(abs, e.acc, other)
    const out = e.b.amount < 0
    const from = out ? e.acc : other
    const to = out ? other : e.acc
    const sent = out ? abs : otherAmt
    const received = out ? otherAmt : abs
    const manual = manualTransfer(from.id, to.id, sent, received, e.b.bookingDate, MATCH_DAYS, 0)
    pushTransfer([e.b], e.b.bookingDate, bankTitle(e.b), from, to, sent, received, 'rule', false, [out ? 'from' : 'to'], manual)
  }

  // B. Carregamentos.
  // Conta de onde costumam sair / onde costumam chegar os carregamentos (pelo
  // histórico do banco, incluindo movimentos já decididos), por moeda.
  function usualAccount(pred: (b: BankTxn) => boolean, currency: string): Account | null {
    const count = new Map<string, number>()
    for (const b of bankTxns) {
      if (!pred(b)) continue
      const acc = appAccOf(b)
      if (acc && acc.currency === currency && acc.currency === b.currency) count.set(acc.id, (count.get(acc.id) ?? 0) + 1)
    }
    const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0]
    return best ? accById.get(best[0]) ?? null : null
  }

  const tops = eligible.filter(e => !usedBank.has(e.b.id) && isCardTopup(e.b))
  const loads = eligible.filter(e => !usedBank.has(e.b.id) && isWalletLoad(e.b))
  for (const top of tops) {
    let best: { e: Elig; score: number } | null = null
    for (const load of loads) {
      if (usedBank.has(load.b.id) || load.acc.id === top.acc.id) continue
      const dd = dayNum(load.b.bookingDate) - dayNum(top.b.bookingDate)
      if (dd < -1 || dd > TOPUP_DAYS) continue
      const expected = load.acc.currency === top.acc.currency ? -load.b.amount : convert(-load.b.amount, load.acc.currency, top.acc.currency, rate)
      const rel = Math.abs(top.b.amount - expected) / expected
      if (rel > (load.acc.currency === top.acc.currency ? FEE_TOLERANCE : FX_TOLERANCE) + 1e-9) continue
      const score = rel * 1000 + Math.abs(dd)
      if (!best || score < best.score) best = { e: load, score }
    }
    if (!best) continue
    const load = best.e
    const sent = -load.b.amount
    const manual = manualTransfer(load.acc.id, top.acc.id, sent, top.b.amount, top.b.bookingDate, TOPUP_DAYS, FEE_TOLERANCE)
    pushTransfer([load.b, top.b], top.b.bookingDate, 'Carregamento', load.acc, top.acc, sent, top.b.amount, 'topup', false, ['from', 'to'], manual)
  }
  // Só um lado.
  for (const load of loads) {
    if (usedBank.has(load.b.id)) continue
    const sent = -load.b.amount
    const prev = appTxns
      .filter(t => t.txnType === 'transfer' && txnFree(t, load.acc.id) && t.accountId === load.acc.id && !!t.toAccountId
        && Math.abs(t.amt - sent) <= Math.max(EPS, sent * FEE_TOLERANCE)
        && dayNum(load.b.bookingDate) - dayNum(t.date) >= -1 && dayNum(load.b.bookingDate) - dayNum(t.date) <= TOPUP_DAYS)
      .sort((a, b) => daysBetween(a.date, load.b.bookingDate) - daysBetween(b.date, load.b.bookingDate))[0]
    if (prev) { pushMatched(load, prev); continue }
    const target = usualAccount(isCardTopup, load.acc.currency) ?? usualAccount(isCardTopup, 'EUR')
    if (!target || target.id === load.acc.id) continue
    pushTransfer([load.b], load.b.bookingDate, 'Carregamento', load.acc, target, sent, toCur(sent, load.acc, target), 'topup', false, ['from'], null)
  }
  for (const top of tops) {
    if (usedBank.has(top.b.id)) continue
    const prev = appTxns
      .filter(t => t.txnType === 'transfer' && txnFree(t, top.acc.id) && t.toAccountId === top.acc.id
        && Math.abs((t.toAmt ?? t.amt) - top.b.amount) <= Math.max(EPS, top.b.amount * FEE_TOLERANCE)
        && dayNum(top.b.bookingDate) - dayNum(t.date) >= -TOPUP_DAYS && dayNum(top.b.bookingDate) - dayNum(t.date) <= 1)
      .sort((a, b) => daysBetween(a.date, top.b.bookingDate) - daysBetween(b.date, top.b.bookingDate))[0]
    if (prev) { pushMatched(top, prev); continue }
    // Sem par há mais de 7 dias: carregamento de outro cartão → receita a rever.
    if (dayNum(today) - dayNum(top.b.bookingDate) > TOPUP_DAYS) continue
    const source = usualAccount(isWalletLoad, top.acc.currency)
    if (!source || source.id === top.acc.id) continue
    const sent = toCur(top.b.amount, top.acc, source)
    pushTransfer([top.b], top.b.bookingDate, 'Carregamento', source, top.acc, sent, top.b.amount, 'topup', false, ['to'], null)
  }

  // 1. Transferências entre contas próprias ligadas: primeiro as seguras
  // (câmbio, ou o nome do titular num dos lados), depois as possíveis.
  for (const confidentOnly of [true, false]) {
    for (const out of eligible) {
      if (out.b.amount >= 0 || usedBank.has(out.b.id) || !isTransferLike(out.b)) continue
      const sent = -out.b.amount
      let best: { e: Elig; score: number; confident: boolean } | null = null
      for (const inn of eligible) {
        if (inn.b.amount <= 0 || usedBank.has(inn.b.id) || inn.acc.id === out.acc.id || !isTransferLike(inn.b)) continue
        if (rejected.has(`${out.b.id}+${inn.b.id}`)) continue
        const days = daysBetween(out.b.bookingDate, inn.b.bookingDate)
        if (days > MATCH_DAYS) continue
        const exchange = isExchange(out.b) && isExchange(inn.b)
        const named = mentionsHolder(out.b, holder) || mentionsHolder(inn.b, holder)
        let diff: number
        if (out.acc.currency === inn.acc.currency) {
          if (Math.abs(inn.b.amount - sent) > EPS) continue
          diff = 0
        } else {
          // Entre moedas só um câmbio, ou uma transferência em nome do titular.
          if (!exchange && !named) continue
          const expected = convert(sent, out.acc.currency, inn.acc.currency, rate)
          diff = Math.abs(inn.b.amount - expected) / expected
          if (diff > FX_TOLERANCE) continue
        }
        const confident = exchange || named
        if (confidentOnly && !confident) continue
        const score = days + diff * 10
        if (!best || score < best.score) best = { e: inn, score, confident }
      }
      if (!best) continue
      const inn = best.e
      const manual = manualTransfer(out.acc.id, inn.acc.id, sent, inn.b.amount, out.b.bookingDate, MATCH_DAYS, 0)
      pushTransfer([out.b, inn.b], out.b.bookingDate, best.confident ? 'Transferência entre contas' : 'Possível transferência',
        out.acc, inn.acc, sent, inn.b.amount, 'pair', !best.confident, ['from', 'to'], manual)
    }
  }

  // 2. Já registada (mesmo tipo, mesma conta, mesmo valor, até 3 dias).
  for (const e of eligible) {
    const { b, acc } = e
    if (usedBank.has(b.id)) continue
    const types = allowedMatchTypes(b)
    const match = appTxns
      .filter(t => txnFree(t, acc.id) && types.includes(t.txnType) && daysBetween(t.date, b.bookingDate) <= MATCH_DAYS)
      .filter(t => { const v = effectOn(t, acc.id); return v !== null && Math.abs(v - b.amount) <= EPS })
      .sort((x, y) => daysBetween(x.date, b.bookingDate) - daysBetween(y.date, b.bookingDate))[0]
    if (match) pushMatched(e, match)
  }
  // 3. Pagamento recorrente vencido. Também aceita a cobrança noutra conta
  // do mesmo banco (mesma ligação, ex. recorrente na Revolut EUR cobrado na
  // Revolut CHF quando a EUR não tem saldo), noutra moeda com o valor
  // convertido; a conta do próprio recorrente tem prioridade.
  const connectionsOf = new Map<string, Set<string>>()
  for (const l of bankAccounts) {
    if (!l.accountId || !l.connectionId) continue
    const set = connectionsOf.get(l.accountId) ?? new Set<string>()
    set.add(l.connectionId)
    connectionsOf.set(l.accountId, set)
  }
  const sameBank = (a: string, c: string) => {
    const x = connectionsOf.get(a), y = connectionsOf.get(c)
    return !!x && !!y && [...x].some(id => y.has(id))
  }
  const usedOccurrence = new Set<string>()
  for (const { b, acc } of eligible) {
    if (usedBank.has(b.id) || b.amount >= 0) continue
    const paid = -b.amount
    let best: { p: RecurringPayment; due: string; days: number; other: boolean } | null = null
    for (const p of recurring) {
      if (!p.active || !p.defaultAccountId || p.amt <= 0) continue
      const other = p.defaultAccountId !== acc.id
      if (other && !sameBank(p.defaultAccountId, acc.id)) continue
      if (!other && p.currency !== b.currency) continue
      const expected = recurringAmountIn(p, acc.currency, rate)
      if (Math.abs(paid - expected) > expected * RECURRING_TOLERANCE + EPS) continue
      for (let off = -RECURRING_DAYS; off <= RECURRING_DAYS; off++) {
        const due = addDaysStr(b.bookingDate, off)
        if (due > today || usedOccurrence.has(`${p.id}|${due}`)) continue
        if (!isDueOn(p, Number(due.slice(0, 4)), Number(due.slice(5, 7)), Number(due.slice(8, 10)))) continue
        const days = Math.abs(off)
        if (!best || Number(other) < Number(best.other) || (other === best.other && days < best.days)) best = { p, due, days, other }
      }
    }
    if (!best) continue
    const paidTxn = appTxns.find(t => t.recurringId === best!.p.id && t.date === best!.due)
    if (paidTxn) {
      // Paga à mão noutra conta: não é "já registada" desta cobrança (a
      // transação está na conta errada); fica como movimento novo.
      if (paidTxn.accountId !== acc.id) continue
      // Ocorrência já paga: "já registada" (se essa transação estiver livre).
      if (!txnFree(paidTxn, acc.id)) continue
      usedTxn.add(paidTxn.id)
      usedBank.add(b.id)
      usedOccurrence.add(`${best.p.id}|${best.due}`)
      items.push({
        kind: 'matched', key: b.id, bank: [b], accountId: acc.id, date: b.bookingDate, amount: b.amount,
        currency: acc.currency, title: bankTitle(b), txn: paidTxn, recurringName: best.p.name,
      })
      continue
    }
    usedBank.add(b.id)
    usedOccurrence.add(`${best.p.id}|${best.due}`)
    items.push({
      kind: 'recurring', key: b.id, bank: [b], accountId: acc.id, date: b.bookingDate, amount: b.amount,
      currency: acc.currency, title: bankTitle(b), payment: best.p, dueDate: best.due,
    })
  }

  // 4. Movimentos novos — categoria sugerida: a última que deste a um
  // movimento do mesmo comerciante.
  const lastCat = new Map<string, string>()
  for (const d of decisions) {
    if (d.status !== 'accepted' || d.kind !== 'new' || !d.category) continue
    const b = bankById.get(d.bankTransactionId)
    if (b) lastCat.set(merchantKey(b), d.category)
  }
  for (const { b, acc } of eligible) {
    if (usedBank.has(b.id)) continue
    items.push({
      kind: 'new', key: b.id, bank: [b], accountId: acc.id, date: b.bookingDate, amount: b.amount,
      currency: acc.currency, title: bankTitle(b), suggestedCat: lastCat.get(merchantKey(b)) ?? 'outros',
    })
  }

  items.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0))

  // Pendentes já registados à mão: mesma regra de "já registada" (mesmo
  // tipo, mesma conta, mesmo valor, até 3 dias), depois dos movimentos
  // lançados — estes têm prioridade sobre cada transação da app.
  for (const p of pending) {
    const types = allowedMatchTypes(p.bank)
    const match = appTxns
      .filter(t => txnFree(t, p.accountId) && types.includes(t.txnType) && daysBetween(t.date, p.date) <= MATCH_DAYS)
      .filter(t => { const v = effectOn(t, p.accountId); return v !== null && Math.abs(v - p.amount) <= EPS })
      .sort((x, y) => daysBetween(x.date, p.date) - daysBetween(y.date, p.date))[0]
    if (match) { usedTxn.add(match.id); p.registered = true }
  }

  // Ignorados: os que foram ignorados juntos (mesma gravação → mesmo
  // decided_at) ficam num só grupo.
  const groups = new Map<string, BankTxn[]>()
  for (const d of decisions) {
    if (d.status !== 'ignored') continue
    const b = bankById.get(d.bankTransactionId)
    if (!b) continue
    const g = d.decidedAt ?? `id:${d.id}`
    groups.set(g, [...(groups.get(g) ?? []), b])
  }
  const ignored: IgnoredItem[] = [...groups.values()]
    .map(bank => ({
      key: bank.map(b => b.id).join('+'), bank,
      accountIds: bank.map(b => bankAccById.get(b.bankAccountId)?.accountId ?? null),
      date: bank.reduce((m, b) => (b.bookingDate > m ? b.bookingDate : m), ''),
      title: bank.map(bankTitle).join(' ⇄ '),
    }))
    .sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0))

  return { items, pending, ignored, unmapped }
}

// Contas da app cujos movimentos do banco estão nesta linha.
export function bankSideAccounts(item: ReviewItem): string[] {
  if (item.kind !== 'transfer') return [item.accountId]
  return item.sides.map(s => (s === 'from' ? item.fromAccountId : item.toAccountId))
}

// Aviso antes de ignorar: um movimento que criaria uma transação deixa de
// contar, e o saldo dessas contas deixa de bater com o banco. Ligar a uma
// transação que já existe ("já registada") não mexe no saldo → sem aviso.
export function ignoreWarning(item: ReviewItem, accName: (id: string) => string): string | null {
  if (item.kind === 'matched' || (item.kind === 'transfer' && item.txn)) return null
  const names = [...new Set(bankSideAccounts(item))].map(id => `«${accName(id)}»`)
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : names[0]
  return `Este movimento não vai contar e o saldo de ${list} deixa de bater com o banco.`
}

// Itens que "Aceitar todas" aceita (as possíveis transferências pedem
// confirmação uma a uma).
export function acceptableInBulk(items: ReviewItem[]): ReviewItem[] {
  return items.filter(i => !(i.kind === 'transfer' && i.possible))
}

// Total das saídas novas por rever, na moeda de visualização.
// Valor esperado de um recorrente na moeda da cobrança.
export function recurringAmountIn(p: RecurringPayment, currency: Currency, rate: number): number {
  return p.currency === currency ? p.amt : round2(convert(p.amt, p.currency, currency, rate))
}

// ─── Saídas do banco ainda sem visto, no saldo ───────────────────────────
//
// Uma saída do banco conta no saldo da conta logo que aparece, mesmo antes
// do visto; uma entrada só conta depois do visto (quando passa a transação
// da app). Por conta da app, na moeda da conta (sempre negativo ou zero):
//   - pendentes (PDNG) negativos, exceto os já registados à mão (regra A) e
//     os com mais de PENDING_MAX_DAYS dias (órfãos: o banco já não os envia
//     mas a sincronização não os apagou);
//   - movimentos lançados negativos ainda por rever: novos, pagamentos
//     recorrentes e transferências sem transação da app (regra B). Os "já
//     registada" ficam de fora: a transação da app já conta.
// Ao dar o visto, o movimento passa a ter decisão e sai da caixa; a
// transação da app criada nessa altura substitui-o, por isso nunca conta duas
// vezes. Ignorar também o tira daqui (um ignorado não conta no saldo).
//
// Assume-se que o banco mantém o entry_reference quando um pendente passa a
// lançado (a linha é a mesma, só muda o estado — ver window.ts). Se não o
// mantiver, o pendente antigo fica órfão: a regra A (já registado à mão), a
// regra B (o lançado conta até ao visto e depois só a transação da app) e o
// limite de 10 dias impedem que a mesma saída conte duas vezes por muito tempo.
// Fica de fora: Ajustar saldo e Atualizar saldo (comparam com o saldo do
// banco, que não inclui pendentes) e as estatísticas (Análise, orçamento,
// Previsão, Calendário), que só usam transações da app.
export const PENDING_MAX_DAYS = 10

export function unreviewedOutflowByAccount(review: ReviewState, bankAccounts: BankAccountLink[], today: string): Map<string, number> {
  const out = new Map<string, number>()
  const add = (accountId: string | null | undefined, amount: number) => {
    if (!accountId || !(amount < 0)) return
    out.set(accountId, round2((out.get(accountId) ?? 0) + amount))
  }
  for (const p of review.pending) {
    if (p.registered || p.date > today || daysBetween(p.date, today) > PENDING_MAX_DAYS) continue
    add(p.accountId, p.amount)
  }
  const appAccOfBank = new Map(bankAccounts.map(l => [l.id, l.accountId]))
  // Cada movimento do banco conta na sua própria conta e no seu valor (um
  // recorrente pode ser cobrado noutra conta do mesmo banco; uma transferência
  // tem dois lados e só a saída conta).
  for (const i of review.items) {
    if (i.kind === 'matched' || (i.kind === 'transfer' && i.txn !== null)) continue
    for (const b of i.bank) add(appAccOfBank.get(b.bankAccountId), b.amount)
  }
  return out
}

export function pendingOutflow(items: ReviewItem[], display: Currency, rate: number): number {
  return items.reduce((s, i) => (i.kind === 'new' && i.amount < 0 ? s + convert(-i.amount, i.currency, display, rate) : s), 0)
}

// ─── Aceitar ─────────────────────────────────────────────────────────────

export interface AcceptPayload {
  bankIds: string[]
  kind: 'new' | 'matched' | 'transfer' | 'recurring'
  transactionId: number | null
  txn: Omit<Transaction, 'id'> | null
  category: string | null
  notes: string | null
}

// Edição de um movimento novo antes do visto.
export interface NewItemEdit {
  // despesa/receita segue o sinal do banco; "transfer" passa-o a
  // transferência para/de outra conta própria
  type: 'expense' | 'income' | 'transfer'
  cat: string
  desc: string
  notes: string
  otherAccountId: string | null   // só numa transferência: a outra conta
}

export function defaultEdit(item: Extract<ReviewItem, { kind: 'new' }>): NewItemEdit {
  return { type: item.amount < 0 ? 'expense' : 'income', cat: item.suggestedCat, desc: item.title, notes: '', otherAccountId: null }
}

export function acceptPayload(item: ReviewItem, accs: Account[], rate: number, edit?: NewItemEdit | null, notes?: string | null): AcceptPayload {
  const bankIds = item.bank.map(b => b.id)
  const note = (edit?.notes ?? notes ?? '').trim() || null
  if (item.kind === 'matched') {
    return { bankIds, kind: 'matched', transactionId: item.txn.id, txn: null, category: null, notes: note }
  }
  if (item.kind === 'transfer') {
    if (item.txn) return { bankIds, kind: 'transfer', transactionId: item.txn.id, txn: null, category: null, notes: note }
    return {
      bankIds, kind: 'transfer', transactionId: null, category: null, notes: note,
      txn: {
        desc: 'Transferência', cat: 'outros', amt: item.amount, date: item.date, currency: item.currency,
        txnType: 'transfer', accountId: item.fromAccountId, toAccountId: item.toAccountId, toAmt: item.toAmount,
      },
    }
  }
  if (item.kind === 'recurring') {
    // Igual a "marcar como pago" (recurringId + data prevista), mas com o
    // valor que o banco realmente debitou.
    return {
      bankIds, kind: 'recurring', transactionId: null, category: item.payment.cat, notes: note,
      txn: {
        desc: item.payment.name, cat: item.payment.cat, amt: item.amount, date: item.dueDate, currency: item.currency,
        txnType: 'expense', accountId: item.accountId, recurringId: item.payment.id,
      },
    }
  }
  const e = edit ?? defaultEdit(item)
  const desc = e.desc.trim() || item.title
  const acc = accs.find(a => a.id === item.accountId)
  const other = e.otherAccountId ? accs.find(a => a.id === e.otherAccountId) : null
  if (e.type === 'transfer' && acc && other) {
    const abs = Math.abs(item.amount)
    const otherAmt = round2(other.currency === acc.currency ? abs : convert(abs, acc.currency, other.currency, rate))
    const outflow = item.amount < 0
    return {
      bankIds, kind: 'new', transactionId: null, category: null, notes: e.notes.trim() || null,
      txn: outflow
        ? { desc, cat: 'outros', amt: abs, date: item.date, currency: acc.currency, txnType: 'transfer', accountId: acc.id, toAccountId: other.id, toAmt: otherAmt }
        : { desc, cat: 'outros', amt: otherAmt, date: item.date, currency: other.currency, txnType: 'transfer', accountId: other.id, toAccountId: acc.id, toAmt: abs },
    }
  }
  // O sinal é sempre o do banco: uma saída é despesa, uma entrada é receita.
  return {
    bankIds, kind: 'new', transactionId: null, category: e.cat, notes: e.notes.trim() || null,
    txn: { desc, cat: e.cat, amt: item.amount, date: item.date, currency: item.currency, txnType: item.amount < 0 ? 'expense' : 'income', accountId: item.accountId },
  }
}
