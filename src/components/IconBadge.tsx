import type { IconSpec } from '@/lib/iconMap'

const SIZES = { xs: 20, sm: 26, md: 32, lg: 40 } as const

interface Props {
  spec: IconSpec
  size?: keyof typeof SIZES
  title?: string
  className?: string
}

// Ícone de linha (cor --ds-on-color, ver .icon-badge) dentro de um círculo com a cor da categoria/tipo.
// Mesmo traço em toda a app; o ícone ocupa ~55% do círculo.
export default function IconBadge({ spec, size = 'sm', title, className }: Props) {
  const px = SIZES[size]
  const Icon = spec.icon
  return (
    <span
      className={`icon-badge${className ? ' ' + className : ''}`}
      style={{ width: px, height: px, background: spec.color }}
      title={title}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      aria-label={title}
    >
      <Icon size={Math.round(px * 0.55)} strokeWidth={2} color="currentColor" aria-hidden="true" />
    </span>
  )
}
