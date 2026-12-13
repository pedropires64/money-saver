import { Currency } from './types'
import { CURRENCY_SYMBOL } from './constants'
import { formatAmount, formatCompactAmount } from './format'

export interface MoneyParts {
  negative: boolean
  prefix: string   // símbolo + espaço se aplicável (ex. '€' ou 'CHF ')
  intPart: string    // com espaço nos milhares
  decPart: string     // sempre 2 dígitos
}

// U+202F (espaço fino insecável) em vez de um espaço normal — visualmente mais
// próximo do que se espera num separador de milhares do que o espaço largo.
// Em <Money> vai numa fonte proporcional (.money-sep): na Geist Mono teria a
// largura de um dígito. Nos tooltips (texto do canvas, fonte proporcional)
// fica com a largura natural.
export const THOUSANDS_SEP = '\u202F'

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS_SEP)
}

function prefixFor(currency: Currency): string {
  return currency === 'EUR' ? CURRENCY_SYMBOL.EUR : CURRENCY_SYMBOL.CHF + ' '
}

// Vírgula decimal, espaço nos milhares, sempre 2 casas — nunca usado para o valor
// guardado, só para o que é mostrado (ver src/components/Money.tsx).
export function formatMoneyParts(amt: number, currency: Currency): MoneyParts {
  const negative = amt < 0
  const abs = Math.abs(Math.round((amt + Number.EPSILON) * 100) / 100)
  const [intDigits, decDigits = '00'] = abs.toFixed(2).split('.')
  return {
    negative,
    prefix: prefixFor(currency),
    intPart: groupThousands(intDigits),
    decPart: decDigits,
  }
}

// Texto simples ("1 234,56 €", "−12,30 CHF") — para onde não dá para usar
// <Money> (tooltips dos gráficos, aria-labels, títulos). Delega no
// formatador central (src/lib/format.ts).
export function formatMoneyText(amt: number, currency: Currency): string {
  return formatAmount(amt, currency)
}

// Compacto para cartões estreitos ("1,2 mil €", "1,2 M €") — formatador central.
export function fmtCompact(amt: number, currency: Currency): string {
  return formatCompactAmount(amt, currency)
}

// ---------------------------------------------------------------------------
// Campos de valor (ver src/components/AmountInput.tsx)
//
// O texto de um campo de valor está sempre no formato "de ecrã": sinal
// opcional, dígitos, vírgula decimal e no máximo N casas (ex. "-1234,5").
// Nunca tem separador de milhares. parseAmount é a ÚNICA forma de passar
// esse texto para número em toda a app.
// ---------------------------------------------------------------------------

// Casas decimais por tipo de campo.
export const DECIMALS = { money: 2, rate: 3, fx: 4, units: 8 } as const

const MINUS_CHARS = /[-−‒–—]/

// Texto de um campo → número. Aceita vírgula ou ponto como decimal (um só),
// ignora espaços. Devolve null se estiver vazio ou não for um número.
export function parseAmount(raw: string | null | undefined): number | null {
  if (raw == null) return null
  let s = String(raw).replace(/[\s  ]/g, '')
  if (s === '') return null
  let negative = false
  if (MINUS_CHARS.test(s[0])) { negative = true; s = s.slice(1) }
  s = s.replace(',', '.')
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return negative ? -n : n
}

// Valida o texto escrito num campo (formato de ecrã, já com vírgula).
// Rejeita um segundo separador e casas a mais.
export function isValidAmountText(s: string, decimals: number, allowNegative: boolean): boolean {
  const sign = allowNegative ? '-?' : ''
  const re = decimals > 0
    ? new RegExp(`^${sign}\\d*(,\\d{0,${decimals}})?$`)
    : new RegExp(`^${sign}\\d*$`)
  return re.test(s)
}

// Texto colado → formato de ecrã. Aceita "17.99", "1.234,56", "1 234,56",
// "1,234.56", "€ 1 234,56", "CHF -12,5"… O ÚLTIMO separador é o decimal,
// exceto nos campos de 2 casas quando há um só separador seguido de
// exatamente 3 dígitos ("1.234", "1,234"), ou quando o último separador se
// repete ("1.234.567"): aí é separador de milhares.
// As casas a mais são cortadas. Devolve null se não houver dígitos.
export function normalizePastedAmount(raw: string, decimals: number, allowNegative: boolean): string | null {
  const firstDigit = raw.search(/\d/)
  if (firstDigit === -1) return null
  const negative = allowNegative && MINUS_CHARS.test(raw.slice(0, firstDigit))
  const s = raw.replace(/[^\d.,]/g, '')
  const seps = s.match(/[.,]/g) ?? []
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','))
  let intDigits: string
  let decDigits = ''
  if (last === -1) {
    intDigits = s
  } else {
    const after = s.slice(last + 1)
    // O último separador repetido ("1.234.567") só pode ser de milhares.
    const lastSepRepeated = seps.filter(c => c === s[last]).length > 1
    const thousandsOnly = lastSepRepeated || (decimals === 2 && seps.length === 1 && after.length === 3)
    if (thousandsOnly) {
      intDigits = s.replace(/[.,]/g, '')
    } else {
      intDigits = s.slice(0, last).replace(/[.,]/g, '')
      decDigits = after.replace(/[.,]/g, '').slice(0, decimals)
    }
  }
  intDigits = intDigits.replace(/^0+(?=\d)/, '')
  if (intDigits === '' && decDigits === '') return null
  if (intDigits === '') intDigits = '0'
  return (negative ? '-' : '') + intDigits + (decimals > 0 && decDigits !== '' ? ',' + decDigits : '')
}

// Número → texto de um campo (para editar valores existentes): vírgula
// decimal, sem milhares. Dinheiro: "17,50" ou "1500" (inteiros sem ",00");
// restantes: sem zeros à direita ("3,2", "0,00012345").
export function formatAmountInput(n: number | null | undefined, decimals: number = DECIMALS.money): string {
  if (n == null || !Number.isFinite(n)) return ''
  let s = n.toFixed(decimals)
  if (decimals === DECIMALS.money) {
    if (s.endsWith('.00')) s = s.slice(0, -3)
  } else if (s.includes('.')) {
    s = s.replace(/0+$/, '').replace(/\.$/, '')
  }
  if (s === '-0') s = '0'
  return s.replace('.', ',')
}
