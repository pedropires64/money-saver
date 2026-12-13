import { Currency } from '@/lib/types'
import { Fragment } from 'react'
import { NARROW_NBSP, NBSP, amountParts, formatCompactAmount } from '@/lib/format'

// Parte inteira com o separador de milhares numa fonte proporcional
// (.money-sep): em fontes mono qualquer espaço ocuparia a largura de um dígito.
function IntDigits({ text }: { text: string }) {
  const groups = text.split(NARROW_NBSP)
  return <>{groups.map((g, i) => (
    <Fragment key={i}>{i > 0 && <span className="money-sep">{NARROW_NBSP}</span>}{g}</Fragment>
  ))}</>
}

interface Props {
  amount: number
  currency: Currency
  compact?: boolean
  showSign?: boolean   // antepõe "+" a valores positivos
  className?: string
}

// Valor monetário pelo formatador central (src/lib/format.ts): "1 234,56 €",
// espaço estreito nos milhares, menos tipográfico (−), símbolo depois do
// número. Decimais e símbolo mais discretos (.money-dec, .money-cur).
// Em modo compact ("1,2 mil €") fica tudo numa cor só: já é um arredondamento.
export default function Money({ amount, currency, compact, showSign, className }: Props) {
  const sign = showSign ? 'always' : 'auto'
  if (compact) {
    return <span className={className}>{formatCompactAmount(amount, currency, { sign })}</span>
  }
  const p = amountParts(amount, currency, { sign })
  return (
    <span className={className}>
      {p.sign}<IntDigits text={p.int} />
      <span className="money-dec"><span className="money-sep">,</span>{p.dec}</span>
      <span className="money-cur">{NBSP}{p.symbol}</span>
    </span>
  )
}
