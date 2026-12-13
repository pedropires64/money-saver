import { Currency } from './types'

// Formatação de valores do novo design system, centralizada em
// Intl.NumberFormat('pt-PT'): "1 234,56 €" — espaço estreito (U+202F) nos
// milhares, também nos números de 4 algarismos (o pt-PT por omissão escreve
// "1234,56"), espaço insecável antes do símbolo e sinal de menos tipográfico
// (U+2212) em vez do hífen.

export const MINUS = '−'
export const NARROW_NBSP = ' '
export const NBSP = ' '

export type SignMode = 'auto' | 'always'

export interface AmountParts {
  sign: '' | '+' | typeof MINUS
  int: string        // com espaço estreito nos milhares
  dec: string        // casas decimais, sem a vírgula ('' se decimals = 0)
  symbol: string     // '€', 'CHF'
}

const numberFormats = new Map<number, Intl.NumberFormat>()
function numberFormat(decimals: number): Intl.NumberFormat {
  let f = numberFormats.get(decimals)
  if (!f) {
    f = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false })
    numberFormats.set(decimals, f)
  }
  return f
}

const symbols = new Map<string, string>()
function currencySymbol(currency: Currency): string {
  let s = symbols.get(currency)
  if (!s) {
    const part = new Intl.NumberFormat('pt-PT', { style: 'currency', currency }).formatToParts(0).find(p => p.type === 'currency')
    s = part?.value ?? currency
    symbols.set(currency, s)
  }
  return s
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, NARROW_NBSP)
}

function signOf(rounded: number, mode: SignMode): AmountParts['sign'] {
  if (rounded < 0) return MINUS
  if (rounded > 0 && mode === 'always') return '+'
  return ''
}

// Partes de um número arredondado (sem símbolo) — base de valores e percentagens.
function numberParts(value: number, decimals: number, mode: SignMode): Omit<AmountParts, 'symbol'> {
  const parts = numberFormat(decimals).formatToParts(Math.abs(value))
  const int = parts.filter(p => p.type === 'integer').map(p => p.value).join('')
  const dec = parts.filter(p => p.type === 'fraction').map(p => p.value).join('')
  const rounded = Number(`${int}.${dec || '0'}`)
  return { sign: signOf(value < 0 ? -rounded : rounded, mode), int: groupThousands(int), dec }
}

export function amountParts(value: number, currency: Currency, opts: { decimals?: number; sign?: SignMode } = {}): AmountParts {
  const { decimals = 2, sign = 'auto' } = opts
  return { ...numberParts(value, decimals, sign), symbol: currencySymbol(currency) }
}

// "1 234,56 €", "−12,30 €", "+8,00 CHF" (texto simples: tooltips, aria-label)
export function formatAmount(value: number, currency: Currency, opts: { decimals?: number; sign?: SignMode } = {}): string {
  const p = amountParts(value, currency, opts)
  return `${p.sign}${p.int}${p.dec ? ',' + p.dec : ''}${NBSP}${p.symbol}`
}

// Variação relativa: 0.084 → "+8,4%", −0.021 → "−2,1%", 0 → "0,0%"
export function formatPercent(ratio: number, opts: { decimals?: number; sign?: SignMode } = {}): string {
  const { decimals = 1, sign = 'always' } = opts
  const p = numberParts(ratio * 100, decimals, sign)
  return `${p.sign}${p.int}${p.dec ? ',' + p.dec : ''}%`
}

// Número sem moeda: "1 234,5"
export function formatNumber(value: number, decimals = 0, sign: SignMode = 'auto'): string {
  const p = numberParts(value, decimals, sign)
  return `${p.sign}${p.int}${p.dec ? ',' + p.dec : ''}`
}

// Compacto para cartões estreitos: abaixo de 1000 o valor completo
// ("987,60 €"); acima, o compacto do pt-PT com uma casa ("1,2 mil €",
// "1,2 M €").
const compactFormats = new Map<string, Intl.NumberFormat>()
export function formatCompactAmount(value: number, currency: Currency, opts: { sign?: SignMode } = {}): string {
  const { sign = 'auto' } = opts
  if (Math.abs(value) < 999.995) return formatAmount(value, currency, { sign })
  let f = compactFormats.get(currency)
  if (!f) {
    f = new Intl.NumberFormat('pt-PT', { notation: 'compact', maximumFractionDigits: 1, minimumFractionDigits: 1 })
    compactFormats.set(currency, f)
  }
  const body = f.format(Math.abs(value)).replace(/\s/g, NBSP)
  return `${signOf(value, sign)}${body}${NBSP}${currencySymbol(currency)}`
}
