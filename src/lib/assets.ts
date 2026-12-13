import { Account, Asset, AssetType, Currency, Debt, DebtType, Position, RateInfo, RecurringPayment, Transaction } from './types'
import { convert, round2 } from './currency'
import { PendingByAccount, computeAccountBalance, pendingOf } from './balance'
import { PatrimonyGroup, patrimonyGroup } from './accounts'

// Ícones por tipo: ver src/lib/iconMap.ts
export const ASSET_TYPE_OPTIONS: Array<{ v: AssetType; label: string }> = [
  { v: 'property', label: 'Imóvel' },
  { v: 'vehicle', label: 'Veículo' },
  { v: 'watch', label: 'Relógio' },
  { v: 'other', label: 'Outro' },
]

export function assetTypeLabel(t: AssetType): string {
  return ASSET_TYPE_OPTIONS.find(o => o.v === t)?.label || t
}

export const DEBT_TYPE_OPTIONS: Array<{ v: DebtType; label: string }> = [
  { v: 'mortgage', label: 'Crédito habitação' },
  { v: 'car_loan', label: 'Crédito automóvel' },
  { v: 'other', label: 'Outro' },
]

// Categoria/ícone/cor do pagamento recorrente criado para a prestação.
export function debtRecurringStyle(t: DebtType): { cat: string; icon: string; color: string } {
  if (t === 'mortgage') return { cat: 'casa', icon: 'home', color: '#A9714B' }
  if (t === 'car_loan') return { cat: 'outros', icon: 'car', color: '#637074' }
  return { cat: 'outros', icon: 'credit-card', color: '#B4B2A9' }
}

export function debtTypeLabel(t: DebtType): string {
  return DEBT_TYPE_OPTIONS.find(o => o.v === t)?.label || t
}

// Diferença do valor atual face ao valor de compra (na moeda do bem).
export function computeAssetChange(asset: Asset): { amount: number; pct: number | null } {
  const amount = asset.currentValue - asset.purchaseValue
  const pct = asset.purchaseValue > 0 ? (amount / asset.purchaseValue) * 100 : null
  return { amount, pct }
}

export interface DebtStatus {
  balance: number        // valor em dívida hoje, na moeda da dívida
  interestPaid: number    // juros pagos desde startDate (0 sem TAN)
  principalPaid: number   // capital abatido desde startDate
  paymentsCount: number
}

// Prestações pagas = transações dos pagamentos recorrentes ligados a esta
// dívida (recurringId → RecurringPayment.debtId), a partir de startDate
// inclusive (a mesma regra do saldo das contas), por ordem de data.
export function debtPayments(debt: Debt, recurring: RecurringPayment[], txns: Transaction[]): Transaction[] {
  const recIds = new Set(recurring.filter(p => p.debtId === debt.id).map(p => p.id))
  return txns
    .filter(t => t.recurringId && recIds.has(t.recurringId) && t.date >= debt.startDate)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
}

// Valor em dívida — nunca guardado. Com TAN, em cada prestação:
// juros = dívida antes da prestação × TAN / 12, e só o capital
// (prestação − juros) abate; se a prestação não cobrir os juros, não abate
// nada. Sem TAN, a prestação abate por inteiro. Prestações noutra moeda são
// convertidas com a taxa atual (como o resto da app).
export function computeDebtStatus(
  debt: Debt, recurring: RecurringPayment[], txns: Transaction[], rateInfo: RateInfo
): DebtStatus {
  const monthlyRate = debt.annualRate ? debt.annualRate / 100 / 12 : 0
  let balance = debt.startingAmount
  let interestPaid = 0
  let principalPaid = 0
  const payments = debtPayments(debt, recurring, txns)
  for (const t of payments) {
    const paid = convert(Math.abs(t.amt), t.currency, debt.currency, rateInfo.rate)
    const interest = round2(balance * monthlyRate)
    const principal = Math.min(balance, Math.max(0, paid - interest))
    interestPaid += Math.min(paid, interest)
    principalPaid += principal
    balance = round2(balance - principal)
  }
  return { balance, interestPaid: round2(interestPaid), principalPaid: round2(principalPaid), paymentsCount: payments.length }
}

// Valor líquido de um bem: valor atual menos as dívidas associadas a ele
// (na moeda do bem).
export function computeAssetNetValue(
  asset: Asset, debts: Debt[], recurring: RecurringPayment[], txns: Transaction[], rateInfo: RateInfo
): number | null {
  const linked = debts.filter(d => d.assetId === asset.id)
  if (linked.length === 0) return null
  const owed = linked.reduce((s, d) => s + convert(computeDebtStatus(d, recurring, txns, rateInfo).balance, d.currency, asset.currency, rateInfo.rate), 0)
  return asset.currentValue - owed
}

export type PatrimonyCategory = PatrimonyGroup | 'bens'

export interface PatrimonyTotals {
  byCategory: Record<PatrimonyCategory, number>   // positivos, na moeda de visualização
  debts: number                                    // positivo (valor em dívida), na moeda de visualização
  total: number                                    // contas + investimentos + bens − dívidas
  byCurrency: Record<Currency, number>             // total líquido por moeda original, sem conversão
}

// Património total = contas (disponível + investido + a receber) + bens −
// dívidas. A compra de um bem a partir de uma conta é uma transferência:
// o saldo da conta desce e o bem entra pelo valor atual — nada é contado a
// dobrar.
export function computePatrimonyTotals(
  accs: Account[], txns: Transaction[], positions: Position[], assets: Asset[], debts: Debt[],
  recurring: RecurringPayment[], displayCurrency: Currency, rateInfo: RateInfo,
  // saídas do banco ainda sem visto (ver review.ts)
  pendingByAccount?: PendingByAccount,
): PatrimonyTotals {
  const byCategory: Record<PatrimonyCategory, number> = { disponivel: 0, investido: 0, receber: 0, bens: 0 }
  const byCurrency: Record<Currency, number> = { EUR: 0, CHF: 0 }
  const toDisp = (v: number, c: Currency) => convert(v, c, displayCurrency, rateInfo.rate)

  for (const a of accs) {
    const bal = computeAccountBalance(a, txns, positions, rateInfo) + pendingOf(pendingByAccount, a.id)
    byCategory[patrimonyGroup(a)] += toDisp(bal, a.currency)
    byCurrency[a.currency] += bal
  }
  for (const a of assets) {
    byCategory.bens += toDisp(a.currentValue, a.currency)
    byCurrency[a.currency] += a.currentValue
  }
  let debtTotal = 0
  for (const d of debts) {
    const owed = computeDebtStatus(d, recurring, txns, rateInfo).balance
    debtTotal += toDisp(owed, d.currency)
    byCurrency[d.currency] -= owed
  }
  const total = byCategory.disponivel + byCategory.investido + byCategory.receber + byCategory.bens - debtTotal
  return { byCategory, debts: debtTotal, total, byCurrency }
}
