import { RecurringPayment, Transaction } from './types'

// month é sempre 1-12 nas funções abaixo (não 0-11 como Date.getMonth()).

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate()
}

// Dia 29/30/31 num mês mais curto desliza para o último dia desse mês.
export function effectiveDay(day: number, year: number, month: number): number {
  return Math.min(day, daysInMonth(year, month))
}

export function isDueOn(p: RecurringPayment, year: number, month: number, day: number): boolean {
  if (!p.active) return false
  if (p.frequency === 'yearly' && p.month !== month) return false
  return effectiveDay(p.day, year, month) === day
}

export function paymentsOnDay(payments: RecurringPayment[], year: number, month: number, day: number): RecurringPayment[] {
  return payments.filter(p => isDueOn(p, year, month, day))
}

// Equivalente mensal (anuais a dividir por 12) — usado no total do Resumo.
export function monthlyEquivalent(p: RecurringPayment): number {
  return p.frequency === 'yearly' ? p.amt / 12 : p.amt
}

function dateStr(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base)
  d.setDate(d.getDate() + days)
  return d
}

export function today(): Date {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

export interface Occurrence {
  payment: RecurringPayment
  date: string   // YYYY-MM-DD da ocorrência
  dayOffset: number // dias relativos a hoje (negativo = passado)
}

// Ocorrências de pagamentos ativos entre startOffset e endOffset dias a partir de
// hoje (inclusive de ambos). Ex.: (-7,-1) = últimos 7 dias; (0,6) = próximos 7 dias (hoje incluído).
export function occurrencesInOffsetRange(payments: RecurringPayment[], startOffset: number, endOffset: number): Occurrence[] {
  const base = today()
  const out: Occurrence[] = []
  for (let off = startOffset; off <= endOffset; off++) {
    const d = addDays(base, off)
    const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate()
    paymentsOnDay(payments, y, m, day).forEach(payment => out.push({ payment, date: dateStr(y, m, day), dayOffset: off }))
  }
  return out
}

// Verificação de "já pago": por recurringId + data prevista, nunca por texto/valor.
export function isPaid(payment: RecurringPayment, dueDate: string, txns: Transaction[]): boolean {
  return txns.some(t => t.recurringId === payment.id && t.date === dueDate)
}

export function relativeDayLabel(offset: number): string {
  if (offset === 0) return 'hoje'
  if (offset === 1) return 'amanhã'
  if (offset === -1) return 'ontem'
  if (offset < 0) return `há ${Math.abs(offset)} dias`
  return `daqui a ${offset} dias`
}
