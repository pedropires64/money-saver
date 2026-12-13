import { Currency } from './types'
import { MN } from './constants'
import { formatMoneyText } from './money'

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

// Converte um valor guardado na moeda `from` para a moeda `to`.
// `rate` é sempre "1 EUR = rate CHF". A conversão só serve para visualização —
// o valor original nunca é alterado/guardado convertido.
export function convert(amt: number, from: Currency, to: Currency, rate: number): number {
  if (from === to) return amt
  return from === 'EUR' ? amt * rate : amt / rate
}

// Formata um valor já na moeda indicada, preservando o sinal, no formato da
// app (vírgula decimal, espaço nos milhares). Ex: fmtMoney(-12.3, 'EUR') -> '-€12,30'
export function fmtMoney(amt: number, currency: Currency): string {
  return formatMoneyText(amt, currency)
}

// 'YYYY-MM-DD' -> 'DD/MM'
export function toDMY(dateStr: string): string {
  if (!dateStr || dateStr.length < 10) return ''
  return `${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}`
}

// Data por extenso em PT-PT: "21 de outubro de 2026" — mês em minúsculas
// (correto a meio de uma frase; para um título usa capitalize() do lado de fora).
export function formatDateLong(d: Date): string {
  return `${d.getDate()} de ${MN[d.getMonth()]} de ${d.getFullYear()}`
}
