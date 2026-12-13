import { Account, Currency } from './types'

export const ACCOUNT_TYPE_OPTIONS: Array<{ v: Account['type']; label: string }> = [
  { v: 'bank', label: 'Banco' },
  { v: 'invest', label: 'Investimento' },
  { v: 'cash', label: 'Dinheiro' },
  { v: 'receive', label: 'A receber' },
]

export function accountTypeLabel(t: Account['type']): string {
  return ACCOUNT_TYPE_OPTIONS.find(o => o.v === t)?.label || t
}

// Três grupos de Património: disponível (banco+dinheiro), investido, a
// receber — a mesma partição usada na barra de distribuição e na lista.
export type PatrimonyGroup = 'disponivel' | 'investido' | 'receber'

export function patrimonyGroup(a: Account): PatrimonyGroup {
  if (a.type === 'invest') return 'investido'
  if (a.type === 'receive') return 'receber'
  return 'disponivel'
}

// Ordem do seletor de conta no formulário: primeiro as contas na mesma moeda
// da transação (banco/dinheiro/a receber), depois as de outra moeda, e as de
// investimento/a receber sempre no fim (raramente usadas para despesas/receitas do dia-a-dia).
export function sortAccountsForPicker(accounts: Account[], currency: Currency): Account[] {
  function tier(a: Account): number {
    if (a.type === 'invest' || a.type === 'receive') return 2
    return a.currency === currency ? 0 : 1
  }
  return [...accounts].sort((a, b) => tier(a) - tier(b))
}
