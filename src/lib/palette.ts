// Paleta das categorias e dos pagamentos (só apresentação).
//
// Nove tons dessaturados com a mesma luminosidade (OKLCH L 0,74 no escuro,
// 0,51 no claro — a mesma do verde e do vermelho de ganhos e perdas) e um
// cinzento-ardósia para cores neutras. Distâncias de tom (H OKLCH): ≥ 30° do
// verde de ganhos (H≈160) e do vermelho de perdas (H≈25), ≥ 40° do champanhe
// (H≈80) — por isso os tons vivem em 120–130° e 190–354°.
// Os valores claro/escuro vivem em design-system.css (--ds-tone-<chave>).
//
// As cores gravadas (categorias, pagamentos) não mudam: toneOf() escolhe, só
// para mostrar, o tom da paleta mais próximo de cada cor gravada.

export type ToneKey =
  | 'rosa' | 'framboesa' | 'ameixa' | 'violeta' | 'indigo'
  | 'azul' | 'petroleo' | 'turquesa' | 'musgo' | 'ardosia'

export interface Tone { key: ToneKey; label: string; hue: number; dark: string; light: string }

export const TONES: Tone[] = [
  { key: 'rosa', label: 'Rosa', hue: 346, dark: '#D197B5', light: '#8B5071' },
  { key: 'framboesa', label: 'Framboesa', hue: 322, dark: '#C39AC9', light: '#7E5485' },
  { key: 'ameixa', label: 'Ameixa', hue: 300, dark: '#B2A0D6', light: '#6E5A92' },
  { key: 'violeta', label: 'Violeta', hue: 276, dark: '#9DA7DE', light: '#586199' },
  { key: 'indigo', label: 'Índigo', hue: 254, dark: '#88AEDD', light: '#406899' },
  { key: 'azul', label: 'Azul', hue: 232, dark: '#75B4D5', light: '#226F91' },
  { key: 'petroleo', label: 'Petróleo', hue: 212, dark: '#6BB9C8', light: '#1D7281' },
  { key: 'turquesa', label: 'Turquesa', hue: 192, dark: '#6ABBB8', light: '#1B7472' },
  { key: 'musgo', label: 'Musgo', hue: 125, dark: '#9FB47C', light: '#5A6F32' },
  { key: 'ardosia', label: 'Ardósia', hue: 235, dark: '#A2ADB3', light: '#5E686E' },
]

// Abaixo disto (croma OKLCH) uma cor gravada conta como neutra → ardósia.
const NEUTRAL_CHROMA = 0.04

function srgbToLinear(c: number): number {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

// Croma e tom (graus) OKLCH de "#RRGGBB"; null se não for uma cor válida.
export function hexToChromaHue(hex: string): { chroma: number; hue: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  const r = srgbToLinear((n >> 16) & 255), g = srgbToLinear((n >> 8) & 255), b = srgbToLinear(n & 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const A = 1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s
  return { chroma: Math.hypot(A, B), hue: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 }
}

const hueDistance = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d }

// Tom da paleta mais próximo de uma cor gravada (por tom OKLCH; neutras → ardósia).
export function toneOf(hex: string | null | undefined): ToneKey {
  const c = hex ? hexToChromaHue(hex) : null
  if (!c || c.chroma < NEUTRAL_CHROMA) return 'ardosia'
  let best: Tone = TONES[0]
  for (const t of TONES) {
    if (t.key === 'ardosia') continue
    if (hueDistance(c.hue, t.hue) < hueDistance(c.hue, best.hue)) best = t
  }
  return best.key
}

// Categorias: tom escolhido à mão para as distinguir (as cores das categorias
// são constantes da app, não dados gravados). Categoria desconhecida → tom
// mais próximo da sua cor.
export const CATEGORY_TONE: Record<string, ToneKey> = {
  // receitas
  salário: 'turquesa',
  ajudas: 'petroleo',
  juros: 'musgo',
  // despesas
  comida: 'musgo',
  cafés: 'ameixa',
  jantares: 'rosa',
  saídas: 'violeta',
  tabaco: 'framboesa',
  subscrições: 'indigo',
  ecom: 'azul',
  casa: 'turquesa',
  seguros: 'petroleo',
  splitwise: 'indigo',
  combustível: 'ardosia',
  outros: 'ardosia',
}

export function categoryTone(cat: string, fallbackHex?: string): ToneKey {
  return CATEGORY_TONE[cat] ?? toneOf(fallbackHex)
}

// Valor CSS do tom (segue o modo claro/escuro sozinho).
export const toneVar = (key: ToneKey) => `var(--ds-tone-${key})`

// Opções do seletor de cor dos pagamentos: um valor por tom (o tom escuro, que
// toneOf() devolve exatamente a esse tom). Os pagamentos já gravados com
// outras cores ficam como estão e são mostrados pelo tom mais próximo.
export const PAYMENT_TONE_COLORS: string[] = TONES.map(t => t.dark)
