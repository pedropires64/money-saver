import { BudgetMap, Currency } from './types'
import { capitalize } from './text'

export const CURRENCIES: Currency[] = ['EUR', 'CHF']
export const CURRENCY_SYMBOL: Record<Currency, string> = { EUR: '€', CHF: 'CHF' }

// Paleta de cores para pagamentos recorrentes (reutiliza as cores já usadas nas categorias).
export const PAYMENT_COLORS = ['#1D9E75', '#378ADD', '#D4537E', '#EF9F27', '#7F77DD', '#E24B4A', '#637074', '#FAC775']

export const CATS = [
  { k: 'salário', c: '#1D9E75' },
  { k: 'ajudas', c: '#5DCAA5' },
  // rendimento de contas remuneradas/fundos (ex. "Atualizar saldo" da Revolut RPA)
  { k: 'juros', c: '#0F6E56' },
  { k: 'ecom', c: '#378ADD' },
  { k: 'splitwise', c: '#888780' },
  { k: 'comida', c: '#EF9F27' },
  { k: 'cafés', c: '#FAC775' },
  { k: 'jantares', c: '#D85A30' },
  { k: 'combustível', c: '#637074' },
  { k: 'saídas', c: '#D4537E' },
  { k: 'tabaco', c: '#E24B4A' },
  { k: 'subscrições', c: '#7F77DD' },
  { k: 'casa', c: '#A9714B' },
  { k: 'seguros', c: '#4C7A8C' },
  { k: 'outros', c: '#B4B2A9' },
]

export const CC: Record<string, string> = Object.fromEntries(CATS.map(c => [c.k, c.c]))

// Nome a mostrar ao utilizador (maiúscula inicial) — o id guardado (chave de
// CATS/CC/BudgetMap, valor de <option>) continua sempre em minúsculas.
export function catLabel(cat: string): string {
  return capitalize(cat)
}

export const MN = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
]

export const EXP = ['comida', 'jantares', 'cafés', 'combustível', 'saídas', 'tabaco', 'subscrições', 'casa', 'seguros', 'outros', 'ecom']

export const DEF_BUD: BudgetMap = {
  comida: 150, jantares: 100, cafés: 60, combustível: 80,
  saídas: 100, tabaco: 40, subscrições: 80, casa: 120, seguros: 60, outros: 100, ecom: 100,
}
