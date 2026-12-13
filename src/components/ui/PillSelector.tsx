// Seletor em pílula (ex. 1D, 7D, 1M, YTD, 1A, Tudo). Cada opção tem 44px
// de altura para o toque; a "face" visível é mais baixa.
interface Props<T extends string> {
  options: readonly { value: T; label: string; aria?: string }[]
  value: T
  onChange: (v: T) => void
  label: string    // descrição do grupo para leitores de ecrã
  wrap?: boolean   // opções com texto comprido: largura natural, passam à linha seguinte
}

export default function PillSelector<T extends string>({ options, value, onChange, label, wrap }: Props<T>) {
  return (
    <div className={`ds-pills${wrap ? ' ds-pills--wrap' : ''}`} role="group" aria-label={label}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          className="ds-pill"
          aria-pressed={o.value === value}
          aria-label={o.aria}
          onClick={() => onChange(o.value)}
        >
          <span className="ds-pill-face">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

export const PERIOD_OPTIONS = [
  { value: '1D', label: '1D', aria: 'um dia' },
  { value: '7D', label: '7D', aria: 'sete dias' },
  { value: '1M', label: '1M', aria: 'um mês' },
  { value: 'YTD', label: 'YTD', aria: 'desde o início do ano' },
  { value: '1A', label: '1A', aria: 'um ano' },
  { value: 'ALL', label: 'Tudo', aria: 'tudo' },
] as const

export type Period = (typeof PERIOD_OPTIONS)[number]['value']
