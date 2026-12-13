import { describe, expect, it } from 'vitest'
import { MINUS, NARROW_NBSP as N, NBSP, amountParts, formatAmount, formatCompactAmount, formatNumber, formatPercent } from './format'

describe('formatAmount (pt-PT)', () => {
  it('espaço estreito nos milhares, também com 4 algarismos, e símbolo depois', () => {
    expect(formatAmount(1234.56, 'EUR')).toBe(`1${N}234,56${NBSP}€`)
    expect(formatAmount(1234567.8, 'EUR')).toBe(`1${N}234${N}567,80${NBSP}€`)
    expect(formatAmount(999.5, 'EUR')).toBe(`999,50${NBSP}€`)
    expect(formatAmount(1234.5, 'CHF')).toBe(`1${N}234,50${NBSP}CHF`)
  })

  it('sinal de menos tipográfico; "+" só quando pedido; zero sem sinal', () => {
    expect(formatAmount(-12.3, 'EUR')).toBe(`${MINUS}12,30${NBSP}€`)
    expect(formatAmount(8, 'EUR', { sign: 'always' })).toBe(`+8,00${NBSP}€`)
    expect(formatAmount(0, 'EUR', { sign: 'always' })).toBe(`0,00${NBSP}€`)
    expect(formatAmount(-0.004, 'EUR')).toBe(`0,00${NBSP}€`)
    expect(formatAmount(-1234, 'EUR', { decimals: 0 })).toBe(`${MINUS}1${N}234${NBSP}€`)
  })

  it('arredonda como o Intl', () => {
    expect(formatAmount(1.005, 'EUR')).toMatch(/^1,0[01]/)
    expect(formatAmount(9999.999, 'EUR')).toBe(`10${N}000,00${NBSP}€`)
  })

  it('partes para o componente (decimais e símbolo separados)', () => {
    expect(amountParts(-1234.5, 'EUR')).toEqual({ sign: MINUS, int: `1${N}234`, dec: '50', symbol: '€' })
  })
})

describe('formatPercent e formatNumber', () => {
  it('variação com sinal sempre, uma casa', () => {
    expect(formatPercent(0.084)).toBe('+8,4%')
    expect(formatPercent(-0.021)).toBe(`${MINUS}2,1%`)
    expect(formatPercent(0)).toBe('0,0%')
    expect(formatPercent(12.5)).toBe(`+1${N}250,0%`)
  })
  it('número simples', () => {
    expect(formatNumber(1234.5, 1)).toBe(`1${N}234,5`)
    expect(formatNumber(-5)).toBe(`${MINUS}5`)
  })
})

describe('formatCompactAmount', () => {
  it('abaixo de mil: valor completo; acima: "mil" e "M" com uma casa', () => {
    expect(formatCompactAmount(987.6, 'EUR')).toBe(`987,60${NBSP}€`)
    expect(formatCompactAmount(1234.5, 'EUR')).toBe(`1,2${NBSP}mil${NBSP}€`)
    expect(formatCompactAmount(15320, 'CHF')).toBe(`15,3${NBSP}mil${NBSP}CHF`)
    expect(formatCompactAmount(1234567, 'EUR')).toBe(`1,2${NBSP}M${NBSP}€`)
    expect(formatCompactAmount(-2500, 'EUR')).toBe(`${MINUS}2,5${NBSP}mil${NBSP}€`)
    expect(formatCompactAmount(2500, 'EUR', { sign: 'always' })).toBe(`+2,5${NBSP}mil${NBSP}€`)
  })
})
