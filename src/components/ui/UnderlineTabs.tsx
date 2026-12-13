import { KeyboardEvent, useRef } from 'react'

// Separadores com sublinhado no tom de destaque. Setas esquerda/direita
// mudam de separador (padrão WAI-ARIA "tabs").
interface Props<T extends string> {
  tabs: readonly { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  label: string
}

export default function UnderlineTabs<T extends string>({ tabs, value, onChange, label }: Props<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  function onKey(e: KeyboardEvent, i: number) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const next = (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
    onChange(tabs[next].value)
    refs.current[next]?.focus()
  }
  return (
    <div className="ds-tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button
          key={t.value}
          ref={el => { refs.current[i] = el }}
          type="button"
          role="tab"
          className="ds-tab"
          aria-selected={t.value === value}
          tabIndex={t.value === value ? 0 : -1}
          onKeyDown={e => onKey(e, i)}
          onClick={() => onChange(t.value)}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}
