import type { LucideIcon } from 'lucide-react'
import { ToneKey, toneVar } from '@/lib/palette'
import type { IconSpec } from '@/lib/iconMap'

// Ícone de linha num círculo (categorias, contas, pagamentos): 40px, ou 32px
// em listas compactas. Sem tom: cartão de nível 2 com borda de 1px; com tom:
// a cor da paleta a 12% e o ícone nessa cor.
interface Props {
  icon: LucideIcon
  tone?: ToneKey
  compact?: boolean
  title?: string
  className?: string
}

export default function IconBox({ icon: Icon, tone, compact, title, className }: Props) {
  const cls = `ds-icon-box${compact ? ' ds-icon-box--compact' : ''}${tone ? ' ds-icon-box--tone' : ''}${className ? ' ' + className : ''}`
  return (
    <span
      className={cls}
      style={tone ? ({ '--tone': toneVar(tone) } as React.CSSProperties) : undefined}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <Icon size={compact ? 16 : 20} aria-hidden="true" />
    </span>
  )
}

// Atalho para um IconSpec do iconMap: com tom (categorias) ou neutro.
export function SpecIcon({ spec, compact, className }: { spec: IconSpec; compact?: boolean; className?: string }) {
  return <IconBox icon={spec.icon} tone={spec.tone} compact={compact} className={className} />
}
