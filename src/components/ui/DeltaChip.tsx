import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { formatPercent } from '@/lib/format'

// Chip de variação: "+8,4%" com fundo tingido (verde/vermelho dessaturados).
// ratio é a variação relativa (0.084 = +8,4%); null → "—".
interface Props {
  ratio: number | null
  label?: string   // descrição para leitores de ecrã, ex. "no último mês"
}

export default function DeltaChip({ ratio, label }: Props) {
  if (ratio === null || !Number.isFinite(ratio)) {
    return <span className="ds-chip ds-chip--flat" aria-label="sem variação">—</span>
  }
  const text = formatPercent(ratio)
  const rounded = Math.round(ratio * 1000)
  const kind = rounded > 0 ? 'pos' : rounded < 0 ? 'neg' : 'flat'
  const Icon = kind === 'pos' ? ArrowUpRight : kind === 'neg' ? ArrowDownRight : null
  return (
    <span className={`ds-chip ds-chip--${kind}`} aria-label={label ? `${text} ${label}` : text}>
      {Icon && <Icon size={16} aria-hidden="true" />}
      <span aria-hidden="true">{text}</span>
    </span>
  )
}
