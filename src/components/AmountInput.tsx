'use client'
import { useRef, type ClipboardEvent, type FormEvent, type InputHTMLAttributes, type Ref } from 'react'
import { DECIMALS, isValidAmountText, normalizePastedAmount } from '@/lib/money'

type NativeProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'inputMode' | 'value' | 'defaultValue' | 'onChange' | 'onPaste'>

interface Props extends NativeProps {
  // Texto no formato de ecrã ("17,99"); passa para número com parseAmount.
  value: string
  onChange: (value: string) => void
  decimals?: number          // DECIMALS.money por omissão
  allowNegative?: boolean    // mostra o botão +/− (o teclado do iPhone não tem "−")
  wrapperClassName?: string  // só com allowNegative
  ref?: Ref<HTMLInputElement>
}

// Campo de valor único para toda a app: type="text" + inputMode="decimal"
// (o teclado decimal português do iPhone só tem vírgula), aceita vírgula e
// ponto e mostra sempre vírgula. Ao escrever rejeita um segundo separador e
// casas a mais; ao colar normaliza "1.234,56", "1,234.56", "€ 1 234,56"…
//
// O DOM é atualizado aqui mesmo (com o cursor reposto) antes de chamar
// onChange — assim o React já encontra o valor certo no campo e não mexe
// nele, e o cursor nunca salta para o fim quando o ponto passa a vírgula.
export default function AmountInput({
  value, onChange, decimals = DECIMALS.money, allowNegative = false,
  wrapperClassName, className, ref, ...rest
}: Props) {
  const innerRef = useRef<HTMLInputElement | null>(null)

  function setRefs(el: HTMLInputElement | null) {
    innerRef.current = el
    if (typeof ref === 'function') ref(el)
    else if (ref) (ref as { current: HTMLInputElement | null }).current = el
  }

  function apply(el: HTMLInputElement, next: string, caret: number) {
    el.value = next
    const c = Math.max(0, Math.min(caret, next.length))
    try { el.setSelectionRange(c, c) } catch { /* campo sem foco */ }
    if (next !== value) onChange(next)
  }

  function handleInput(e: FormEvent<HTMLInputElement>) {
    const el = e.currentTarget
    const raw = el.value
    const caret = el.selectionStart ?? raw.length
    // Ponto → vírgula e "−" → "-": mesma largura, o cursor fica onde estava.
    let next = raw.replace(/\./g, ',').replace(/[−‒–—]/g, '-')
    let shift = 0
    // ",5" → "0,5" (e "-,5" → "-0,5")
    const lead = next.match(/^(-?),/)
    if (lead) { next = lead[1] + '0' + next.slice(lead[1].length); shift = 1 }
    if (isValidAmountText(next, decimals, allowNegative)) {
      apply(el, next, caret + shift)
    } else {
      // Rejeita: repõe o texto anterior com o cursor onde estava antes da tecla.
      const old = value
      apply(el, old, caret - (raw.length - old.length))
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData('text')
    e.preventDefault()
    const pasted = normalizePastedAmount(text, decimals, allowNegative)
    if (pasted === null) return
    const el = e.currentTarget
    const old = el.value
    const start = el.selectionStart ?? old.length
    const end = el.selectionEnd ?? old.length
    const combined = old.slice(0, start) + pasted + old.slice(end)
    // Colar no meio de um valor só se o resultado continuar válido; caso
    // contrário (o caso normal: colar um valor completo) substitui tudo.
    if (old !== '' && isValidAmountText(combined, decimals, allowNegative)) {
      apply(el, combined, start + pasted.length)
    } else {
      apply(el, pasted, pasted.length)
    }
  }

  function toggleSign() {
    const next = value.startsWith('-') ? value.slice(1) : '-' + value
    onChange(next)
    innerRef.current?.focus()
  }

  const input = (
    <input
      {...rest}
      ref={setRefs}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      className={`amt-input${className ? ' ' + className : ''}`}
      value={value}
      onChange={handleInput}
      onPaste={handlePaste}
    />
  )

  if (!allowNegative) return input
  return (
    <div className={`amt-signed${wrapperClassName ? ' ' + wrapperClassName : ''}`}>
      {input}
      <button type="button" className="amt-sign-btn" onClick={toggleSign} disabled={rest.disabled}
        // Não rouba o foco ao campo — campos que gravam no blur (ex. ajuste
        // de saldo) não gravam a meio de trocar o sinal.
        onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}
        aria-label={value.startsWith('-') ? 'tornar positivo' : 'tornar negativo'}>
        +/−
      </button>
    </div>
  )
}
