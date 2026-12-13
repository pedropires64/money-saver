import { Account, Position, RateInfo, Transaction } from './types'
import { convert } from './currency'

// Só despesas/receitas contam para estatísticas/categorias/orçamento — ajustes
// de saldo e transferências entre contas nunca entram nesses cálculos.
export function isCountedTxn(t: Transaction): boolean {
  return t.txnType === 'expense' || t.txnType === 'income'
}

function ownPositionsOf(account: Account, positions?: Position[]): Position[] {
  if (account.type !== 'invest' || !positions) return []
  return positions.filter(p => p.accountId === account.id)
}

// Valor das posições de uma conta de investimento, na moeda da conta.
export function computePositionsValue(account: Account, positions: Position[], rateInfo?: RateInfo): number {
  return ownPositionsOf(account, positions)
    .reduce((s, p) => s + convert(p.currentValue, p.currency, account.currency, rateInfo?.rate ?? 1), 0)
}

// Dinheiro da conta que não está em posições ("Liquidez"), na moeda da conta.
// - Conta sem posições: é o saldo de sempre (saldo de partida + movimentos).
// - Conta de investimento com posições: o saldo de partida deixa de contar
//   (passou para as posições) e só contam os movimentos a partir de startDate:
//   entram transferências recebidas, receitas e ajustes; saem transferências
//   enviadas (incluindo "Investir" feito a partir desta conta) e despesas.
//   Uma transferência recebida que vai diretamente para uma posição
//   (toPositionId de uma posição que ainda existe) não passa pela liquidez —
//   se essa posição for apagada, o dinheiro volta a contar como liquidez.
export function computeAccountLiquidity(account: Account, allTxns: Transaction[], positions?: Position[]): number {
  const own = ownPositionsOf(account, positions)
  const hasPositions = own.length > 0
  const positionIds = new Set((positions ?? []).map(p => p.id))
  let balance = hasPositions ? 0 : account.startingBalance
  for (const t of allTxns) {
    if (t.date < account.startDate) continue
    if (t.txnType === 'transfer') {
      if (t.accountId === account.id) balance -= t.amt
      const intoPosition = hasPositions && !!t.toPositionId && positionIds.has(t.toPositionId)
      if (t.toAccountId === account.id && !intoPosition) balance += t.toAmt ?? t.amt
      continue
    }
    if (t.accountId !== account.id) continue
    balance += t.accountAmt ?? t.amt
  }
  return balance
}

// Saídas do banco ainda sem visto, por conta da app (moeda da conta, ≤ 0):
// ver unreviewedOutflowByAccount em review.ts. Somam-se ao saldo mostrado
// (Disponível, saldo por conta, Património, Nova transação), nunca ao saldo
// usado por Ajustar saldo e Atualizar saldo.
export type PendingByAccount = ReadonlyMap<string, number>

export function pendingOf(pending: PendingByAccount | undefined, accountId: string): number {
  return pending?.get(accountId) ?? 0
}

// Saldo calculado de uma conta. Para contas de investimento COM posições é
// Posições + Liquidez; para as restantes, saldo de partida + movimentos a
// partir de startDate. Sem `positions`, as posições não são consideradas.
export function computeAccountBalance(
  account: Account, allTxns: Transaction[], positions?: Position[], rateInfo?: RateInfo
): number {
  const liquidity = computeAccountLiquidity(account, allTxns, positions)
  if (ownPositionsOf(account, positions).length === 0) return liquidity
  return computePositionsValue(account, positions!, rateInfo) + liquidity
}

// "Atualizar saldo" de uma conta manual remunerada (ex. Revolut RPA): acerta
// com o saldo real indicado pelo banco. A diferença a mais é rendimento
// (receita "juros", conta nas estatísticas); a menos é um ajuste (fora das
// estatísticas). Sem diferença → nada a registar.
export function balanceUpdateTxn(account: Account, currentBalance: number, realBalance: number, date: string): Omit<Transaction, 'id'> | null {
  const delta = Math.round((realBalance - currentBalance) * 100) / 100
  if (Math.abs(delta) < 0.005) return null
  if (delta > 0) {
    return { desc: 'Juros', cat: 'juros', amt: delta, date, currency: account.currency, accountId: account.id, txnType: 'income' }
  }
  return { desc: 'Ajuste de saldo', cat: 'ajuste', amt: delta, date, currency: account.currency, accountId: account.id, txnType: 'adjustment' }
}
