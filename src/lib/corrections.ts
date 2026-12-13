import { Account, BankAccountLink, BankTxn, Currency, ReviewDecision, Transaction } from './types'
import { convert, round2 } from './currency'
import {
  OwnAccountRule, holderForms, isCardTopup, isExchange, isPending, isWalletLoad, matchOwnRule, mentionsHolder,
} from './bankRules'
import { bankTitle } from './review'

// Correção de movimentos do banco já decididos — cálculo puro. Encontra as
// decisões que as regras novas teriam tomado de outra forma e propõe a
// conversão; quem grava é review_correct (ver db.ts), que guarda o estado
// anterior para "Desfazer".
//   - rule: movimento de uma conta própria não ligada (fundos flexíveis,
//     Robo) aceite como receita/despesa, ignorado, ou junto por engano a
//     outra conta → transferência com a conta manual (o outro lado do par
//     errado volta à caixa);
//   - topup: carregamento Caixa → Revolut aceite como receita e/ou despesa
//     (ou com um lado ignorado) → uma só transferência;
//   - false_transfer: transferência entre contas ligadas sem o nome do
//     titular nem câmbio → os dois movimentos voltam à caixa.
// Movimentos ligados a transações registadas à mão ("já registada",
// pagamento recorrente) nunca são mexidos.

const TOPUP_DAYS = 7
const FEE_TOLERANCE = 0.01
const FX_TOLERANCE = 0.03

export type CorrectionKind = 'topup' | 'rule' | 'false_transfer'

export interface Correction {
  key: string
  kind: CorrectionKind
  title: string
  date: string
  amount: number
  currency: Currency
  before: string[]
  after: string
  // o que review_correct faz
  bankIds: string[]               // decisões destes movimentos são substituídas
  deleteTxnIds: number[]          // transações criadas pela caixa, a apagar
  txn: Omit<Transaction, 'id'> | null   // transferência a criar…
  linkTxnId: number | null        // …ou transferência que já existe
  linkBankIds: string[]           // ficam ligados; os restantes voltam à caixa
}

export interface CorrectionInput {
  bankAccounts: BankAccountLink[]
  bankTxns: BankTxn[]
  decisions: ReviewDecision[]
  txns: Transaction[]
  accs: Account[]
  rate: number
  ownRules: OwnAccountRule[]
  holderName: string | null
}

function dayNum(d: string): number {
  return Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 86400000
}

export function findCorrections(input: CorrectionInput): Correction[] {
  const { bankAccounts, bankTxns, decisions, txns, accs, rate, ownRules } = input
  const forms = holderForms(input.holderName)
  const accById = new Map(accs.map(a => [a.id, a]))
  const bankAccById = new Map(bankAccounts.map(b => [b.id, b]))
  const bankById = new Map(bankTxns.map(b => [b.id, b]))
  const txnById = new Map(txns.map(t => [t.id, t]))
  const decOf = new Map(decisions.map(d => [d.bankTransactionId, d]))
  const decsByTxn = new Map<number, ReviewDecision[]>()
  for (const d of decisions) if (d.transactionId !== null) decsByTxn.set(d.transactionId, [...(decsByTxn.get(d.transactionId) ?? []), d])
  const name = (id: string | null | undefined) => (id ? accById.get(id)?.name ?? 'Conta' : 'Sem conta')

  function accOf(b: BankTxn): Account | null {
    const link = bankAccById.get(b.bankAccountId)
    const acc = link?.accountId ? accById.get(link.accountId) : undefined
    if (!acc || acc.currency !== b.currency || b.bookingDate < acc.startDate) return null
    if (isPending(b) || b.status === 'CNCL' || b.status === 'RJCT') return null
    return acc
  }
  const toCur = (amount: number, from: Account, to: Account) =>
    round2(from.currency === to.currency ? amount : convert(amount, from.currency, to.currency, rate))
  // Ligado a algo registado à mão: não mexer.
  const locked = (d: ReviewDecision | undefined) => !!d && (d.kind === 'matched' || d.kind === 'recurring')
  const txnOf = (d: ReviewDecision | undefined) => (d?.transactionId != null ? txnById.get(d.transactionId) ?? null : null)

  function describe(b: BankTxn): string {
    const d = decOf.get(b.id)
    const where = name(accOf(b)?.id)
    if (!d) return `«${bankTitle(b)}» em ${where}: por decidir`
    if (d.status === 'ignored') return `«${bankTitle(b)}» em ${where}: ignorado (não conta no saldo)`
    const t = txnOf(d)
    if (!t) return `«${bankTitle(b)}» em ${where}: aceite`
    if (t.txnType === 'transfer') return `«${bankTitle(b)}»: transferência ${name(t.accountId)} → ${name(t.toAccountId)}`
    return `«${bankTitle(b)}» em ${where}: ${t.txnType === 'income' ? 'receita' : t.txnType === 'expense' ? 'despesa' : 'ajuste'}`
  }

  // Outros movimentos ligados à mesma transferência (o par errado).
  function partnersOf(t: Transaction | null, except: string[]): BankTxn[] {
    if (!t || t.txnType !== 'transfer') return []
    return (decsByTxn.get(t.id) ?? [])
      .filter(d => !except.includes(d.bankTransactionId))
      .map(d => bankById.get(d.bankTransactionId))
      .filter((b): b is BankTxn => !!b)
  }

  const out: Correction[] = []
  const used = new Set<string>()

  // ── Regras de conta própria ──
  for (const b of bankTxns) {
    if (used.has(b.id)) continue
    const acc = accOf(b)
    const rule = acc ? matchOwnRule(b, ownRules) : null
    const other = rule ? accById.get(rule.accountId) : undefined
    const d = decOf.get(b.id)
    if (!acc || !other || other.id === acc.id || !d || locked(d)) continue
    const t = txnOf(d)
    const involves = (id: string) => t?.accountId === id || t?.toAccountId === id
    if (d.status === 'accepted' && t?.txnType === 'transfer' && involves(acc.id) && involves(other.id)) continue
    const abs = Math.abs(b.amount)
    const isOut = b.amount < 0
    const from = isOut ? acc : other
    const to = isOut ? other : acc
    const partners = partnersOf(t, [b.id])
    if (partners.some(p => locked(decOf.get(p.id)))) continue
    for (const p of partners) used.add(p.id)
    used.add(b.id)
    out.push({
      key: `rule:${b.id}`, kind: 'rule', date: b.bookingDate, amount: abs, currency: acc.currency,
      title: `${isOut ? 'Depósito em' : 'Levantamento de'} ${other.name}`,
      before: [describe(b), ...partners.map(p => `«${bankTitle(p)}» em ${name(accOf(p)?.id)}: estava junto a este — volta à caixa de revisão`)],
      after: `Transferência ${from.name} → ${to.name}`,
      bankIds: [b.id, ...partners.map(p => p.id)],
      deleteTxnIds: t ? [t.id] : [],
      txn: {
        desc: bankTitle(b), cat: 'outros', amt: isOut ? abs : toCur(abs, acc, other), date: b.bookingDate, currency: from.currency,
        txnType: 'transfer', accountId: from.id, toAccountId: to.id, toAmt: isOut ? toCur(abs, acc, other) : abs,
      },
      linkTxnId: null,
      linkBankIds: [b.id],
    })
  }

  // ── Carregamentos ──
  const tops = bankTxns.filter(b => !used.has(b.id) && isCardTopup(b) && accOf(b))
    .sort((x, y) => (x.bookingDate < y.bookingDate ? -1 : 1))
  const loads = bankTxns.filter(b => !used.has(b.id) && isWalletLoad(b) && accOf(b))
  const pairs: Array<{ top: BankTxn | null; load: BankTxn | null }> = []
  const paired = new Set<string>()
  for (const top of tops) {
    const topAcc = accOf(top)!
    let best: { load: BankTxn; score: number } | null = null
    for (const load of loads) {
      const loadAcc = accOf(load)!
      if (paired.has(load.id) || loadAcc.id === topAcc.id) continue
      const dd = dayNum(load.bookingDate) - dayNum(top.bookingDate)
      if (dd < -1 || dd > TOPUP_DAYS) continue
      const expected = loadAcc.currency === topAcc.currency ? -load.amount : convert(-load.amount, loadAcc.currency, topAcc.currency, rate)
      const rel = Math.abs(top.amount - expected) / expected
      if (rel > (loadAcc.currency === topAcc.currency ? FEE_TOLERANCE : FX_TOLERANCE) + 1e-9) continue
      const score = rel * 1000 + Math.abs(dd)
      if (!best || score < best.score) best = { load, score }
    }
    if (best) paired.add(best.load.id)
    pairs.push({ top, load: best?.load ?? null })
  }
  for (const load of loads) if (!paired.has(load.id)) pairs.push({ top: null, load })

  // Conta onde costumam chegar os carregamentos (para uma saída sem par).
  function usualTopupAccount(currency: string): Account | null {
    const count = new Map<string, number>()
    for (const b of bankTxns) {
      const a = isCardTopup(b) ? accOf(b) : null
      if (a && a.currency === currency) count.set(a.id, (count.get(a.id) ?? 0) + 1)
    }
    const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0]
    return best ? accById.get(best[0]) ?? null : null
  }

  for (const { top, load } of pairs) {
    if (!load) continue   // TOPUP sem par na Caixa: receita, está certo
    const sides = [load, top].filter((b): b is BankTxn => !!b)
    const ds = sides.map(b => decOf.get(b.id))
    if (ds.every(d => !d) || ds.some(locked)) continue
    const loadAcc = accOf(load)!
    const topAcc = top ? accOf(top)! : usualTopupAccount(loadAcc.currency)
    if (!topAcc || topAcc.id === loadAcc.id) continue
    const ts = ds.map(txnOf)
    const good = ts.find(t => t?.txnType === 'transfer' && t.accountId === loadAcc.id && t.toAccountId === topAcc.id) ?? null
    // Já certo: os lados decididos estão todos ligados à transferência certa.
    if (good && ds.every((d, i) => !d || (d.status === 'accepted' && ts[i]?.id === good.id))) continue
    const wrong = ts.filter((t): t is Transaction => !!t && t.id !== good?.id)
    const partners = wrong.flatMap(t => partnersOf(t, sides.map(s => s.id)))
    if (partners.some(p => locked(decOf.get(p.id)))) continue
    for (const b of [...sides, ...partners]) used.add(b.id)
    const sent = -load.amount
    const received = top ? top.amount : toCur(sent, loadAcc, topAcc)
    out.push({
      key: `topup:${sides.map(s => s.id).join('+')}`, kind: 'topup', date: (top ?? load).bookingDate, amount: sent, currency: loadAcc.currency,
      title: `Carregamento ${loadAcc.name} → ${topAcc.name}`,
      before: [...sides.map(describe), ...partners.map(p => `«${bankTitle(p)}» em ${name(accOf(p)?.id)}: estava junto a este — volta à caixa de revisão`)],
      after: good ? `Liga os dois lados à transferência ${loadAcc.name} → ${topAcc.name} que já existe` : `Transferência ${loadAcc.name} → ${topAcc.name}`,
      bankIds: [...sides.map(s => s.id), ...partners.map(p => p.id)],
      deleteTxnIds: [...new Set(wrong.map(t => t.id))],
      txn: good ? null : {
        desc: 'Carregamento', cat: 'outros', amt: sent, date: (top ?? load).bookingDate, currency: loadAcc.currency,
        txnType: 'transfer', accountId: loadAcc.id, toAccountId: topAcc.id, toAmt: received,
      },
      linkTxnId: good?.id ?? null,
      linkBankIds: sides.map(s => s.id),
    })
  }

  // ── Transferências falsas entre contas ligadas ──
  for (const [txnId, ds] of decsByTxn) {
    const t = txnById.get(txnId)
    if (!t || t.txnType !== 'transfer' || ds.length < 2 || ds.some(d => d.kind !== 'transfer')) continue
    const sides = ds.map(d => bankById.get(d.bankTransactionId)).filter((b): b is BankTxn => !!b)
    if (sides.length !== ds.length || sides.some(b => used.has(b.id))) continue
    const o = sides.find(b => b.amount < 0)
    const i = sides.find(b => b.amount > 0)
    if (!o || !i) continue
    const ok = (isWalletLoad(o) && isCardTopup(i)) || (isExchange(o) && isExchange(i)) || mentionsHolder(o, forms) || mentionsHolder(i, forms)
    if (ok) continue
    for (const b of sides) used.add(b.id)
    out.push({
      key: `false:${txnId}`, kind: 'false_transfer', date: t.date, amount: t.amt, currency: t.currency,
      title: `Transferência ${name(t.accountId)} → ${name(t.toAccountId)} sem o teu nome`,
      before: sides.map(b => `«${bankTitle(b)}» em ${name(accOf(b)?.id)}`),
      after: 'Apaga a transferência; os dois movimentos voltam à caixa de revisão, para os aceitares como despesa e receita',
      bankIds: sides.map(b => b.id), deleteTxnIds: [txnId], txn: null, linkTxnId: null, linkBankIds: [],
    })
  }

  return out.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0))
}

// Aplica as correções sobre o estado local (o mesmo que review_correct faz
// na BD) — usado nos testes e no modo demo.
export function applyCorrectionsLocally(
  corrections: Correction[], txns: Transaction[], decisions: ReviewDecision[], nextTxnId: () => number, now: string,
): { txns: Transaction[]; decisions: ReviewDecision[] } {
  let ts = [...txns]
  let ds = [...decisions]
  for (const c of corrections) {
    const del = new Set(c.deleteTxnIds.filter(id => ds.every(d => d.transactionId !== id || c.bankIds.includes(d.bankTransactionId))))
    ds = ds.filter(d => !c.bankIds.includes(d.bankTransactionId) && !(d.transactionId !== null && del.has(d.transactionId)))
    ts = ts.filter(t => !del.has(t.id))
    let target = c.linkTxnId
    if (target === null && c.txn) {
      target = nextTxnId()
      ts.push({ ...c.txn, id: target } as Transaction)
    }
    if (target !== null) {
      for (const b of c.linkBankIds) {
        ds.push({ id: `corr-${b}`, bankTransactionId: b, status: 'accepted', kind: 'transfer', transactionId: target, category: null, notes: 'Corrigido', decidedAt: now })
      }
    }
  }
  return { txns: ts, decisions: ds }
}
