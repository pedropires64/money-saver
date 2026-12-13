import { describe, expect, it } from 'vitest'
import { PAYMENT_TONE_COLORS, TONES, categoryTone, hexToChromaHue, toneOf } from './palette'
import { CATS, PAYMENT_COLORS } from './constants'

describe('toneOf (cor gravada → tom da paleta, só apresentação)', () => {
  it('mapeia pelo tom mais próximo', () => {
    expect(toneOf('#378ADD')).toBe('indigo')
    expect(toneOf('#7F77DD')).toBe('violeta')
    expect(toneOf('#D4537E')).toBe('rosa')
    expect(toneOf('#1D9E75')).toBe('turquesa')
  })
  it('laranjas e âmbar não ficam laranja (nenhum tom perto do champanhe)', () => {
    for (const h of ['#EF9F27', '#E8743B', '#FAC775']) expect(toneOf(h)).not.toBe('ardosia')
    for (const t of TONES.filter(t => t.key !== 'ardosia')) {
      const d = Math.min(Math.abs(t.hue - 80), 360 - Math.abs(t.hue - 80))
      expect(d).toBeGreaterThanOrEqual(40)
    }
  })
  it('nenhum tom a menos de 30° do verde de ganhos nem do vermelho de perdas (nos dois modos)', () => {
    const gainLoss = ['#7DBF9B', '#E08F8A', '#2D7350', '#A84540'].map(h => hexToChromaHue(h)!.hue)
    for (const t of TONES.filter(t => t.key !== 'ardosia')) {
      for (const hex of [t.dark, t.light]) {
        const h = hexToChromaHue(hex)!.hue
        for (const g of gainLoss) {
          const d = Math.min(Math.abs(h - g), 360 - Math.abs(h - g))
          expect(d, `${t.key} ${hex}`).toBeGreaterThanOrEqual(30)
        }
      }
    }
  })
  it('cada opção do seletor de pagamentos mostra exatamente o seu tom', () => {
    expect(PAYMENT_TONE_COLORS).toHaveLength(10)
    PAYMENT_TONE_COLORS.forEach((h, i) => expect(toneOf(h)).toBe(TONES[i].key))
  })
  it('neutras, inválidas e vazias → ardósia', () => {
    expect(toneOf('#637074')).toBe('ardosia')
    expect(toneOf('#888780')).toBe('ardosia')
    expect(toneOf('vermelho')).toBe('ardosia')
    expect(toneOf(null)).toBe('ardosia')
  })
  it('todas as cores da paleta antiga e das categorias têm tom', () => {
    for (const h of PAYMENT_COLORS) expect(TONES.map(t => t.key)).toContain(toneOf(h))
    for (const c of CATS) expect(TONES.map(t => t.key)).toContain(categoryTone(c.k, c.c))
  })
  it('hexToChromaHue', () => {
    expect(hexToChromaHue('#000000')?.chroma).toBeCloseTo(0, 5)
    expect(hexToChromaHue('xyz')).toBeNull()
  })
})
