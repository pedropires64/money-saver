import { Currency } from '@/lib/types'
import { NBSP, SignMode, amountParts } from '@/lib/format'

// Valor monetário do novo design system: fonte proporcional com algarismos
// tabulares, decimais e símbolo mais discretos. Três tamanhos:
//   xl — número principal de um ecrã (peso 200)
//   l  — valor de cartão (peso 300)
//   m  — linhas de lista (peso 400)
interface Props {
  value: number
  currency: Currency
  size?: 'xl' | 'l' | 'm'
  sign?: SignMode
  decimals?: number
  tone?: 'auto' | 'none'   // auto: verde/vermelho conforme o sinal (só com sign="always")
  className?: string
}

export default function Amount({ value, currency, size = 'm', sign = 'auto', decimals = 2, tone = 'none', className }: Props) {
  const p = amountParts(value, currency, { sign, decimals })
  const toneClass = tone === 'auto' ? (p.sign === '+' ? ' ds-num--pos' : p.sign ? ' ds-num--neg' : '') : ''
  return (
    <span className={`ds-num ds-num--${size}${toneClass}${className ? ' ' + className : ''}`}>
      {p.sign}{p.int}
      {p.dec && <span className="ds-num-dec">,{p.dec}</span>}
      <span className="ds-num-cur">{NBSP}{p.symbol}</span>
    </span>
  )
}
