import { Currency, Transaction } from './types'
import { convert } from './currency'
import { isCountedTxn } from './balance'

export interface CategoryRow {
  k: string     // chave da categoria
  v: number     // total (positivo) na moeda de visualização
  pct: number   // % do total do tipo (0–100)
}

// Linhas "Despesas/Receitas por categoria": só despesas/receitas (nunca
// transferências nem ajustes), só categorias com movimento, da maior para a
// menor. Usado no ecrã Categorias e no cartão "Categorias" do ecrã principal.
export function categoryRows(
  txns: Transaction[], kind: 'despesas' | 'receitas', displayCurrency: Currency, rate: number,
): { rows: CategoryRow[]; total: number } {
  const map: Record<string, number> = {}
  let total = 0
  for (const t of txns) {
    if (!isCountedTxn(t)) continue
    if (kind === 'despesas' ? t.amt >= 0 : t.amt <= 0) continue
    const v = Math.abs(convert(t.amt, t.currency, displayCurrency, rate))
    map[t.cat] = (map[t.cat] || 0) + v
    total += v
  }
  const rows = Object.entries(map)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => ({ k, v, pct: total > 0 ? (v / total) * 100 : 0 }))
    .sort((a, b) => b.v - a.v)
  return { rows, total }
}
