'use client'
import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { AuthErrorCode } from '@/lib/auth'
import AppLogo from '@/components/AppLogo'

const CODE_LENGTH = 6

interface Props {
  email: string
  onChangeEmail: () => void
  onVerify: (code: string) => void
  loading: boolean
  error: string
  errorCode: AuthErrorCode | null
  onResend: () => void
  resendLoading: boolean
  resendCooldown: number
}

export default function CodeStep({
  email, onChangeEmail, onVerify, loading, error, errorCode, onResend, resendLoading, resendCooldown,
}: Props) {
  const [digits, setDigits] = useState<string[]>(Array(CODE_LENGTH).fill(''))
  const [shake, setShake] = useState(false)
  const refs = useRef<Array<HTMLInputElement | null>>([])
  const locked = loading || errorCode === 'too_many_attempts'

  // Um erro novo limpa as caixas e dispara o "abanão" — ajustado durante o
  // render (em vez de um efeito) para não disparar um setState síncrono
  // dentro de useEffect; o foco e o fim do abanão (imperativos/assíncronos,
  // isso sim próprio de um efeito) seguem abaixo.
  const [seenError, setSeenError] = useState(error)
  if (error !== seenError) {
    setSeenError(error)
    if (error) {
      setDigits(Array(CODE_LENGTH).fill(''))
      setShake(true)
    }
  }

  // O abanão já respeita prefers-reduced-motion — ver a regra global em globals.css.
  useEffect(() => {
    if (!shake) return
    refs.current[0]?.focus()
    const t = setTimeout(() => setShake(false), 400)
    return () => clearTimeout(t)
  }, [shake])

  function setDigitAt(i: number, val: string) {
    setDigits(prev => {
      const next = [...prev]
      next[i] = val
      return next
    })
  }

  function handleChange(i: number, raw: string) {
    const val = raw.replace(/\D/g, '').slice(-1)
    setDigitAt(i, val)
    if (!val) return
    if (i < CODE_LENGTH - 1) {
      refs.current[i + 1]?.focus()
      return
    }
    const code = digits.map((d, idx) => (idx === i ? val : d)).join('')
    if (code.length === CODE_LENGTH) onVerify(code)
  }

  function handleKeyDown(i: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Backspace') return
    if (digits[i]) {
      setDigitAt(i, '')
    } else if (i > 0) {
      refs.current[i - 1]?.focus()
      setDigitAt(i - 1, '')
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, CODE_LENGTH)
    if (!text) return
    e.preventDefault()
    const next = Array(CODE_LENGTH).fill('')
    for (let i = 0; i < text.length; i++) next[i] = text[i]
    setDigits(next)
    refs.current[Math.min(text.length, CODE_LENGTH) - 1]?.focus()
    if (text.length === CODE_LENGTH) onVerify(text)
  }

  return (
    <div className="auth-card">
      <AppLogo />
      <div className="auth-title">Verifica o teu email</div>
      <div className="auth-subtitle">
        Enviámos um código de 6 dígitos para <strong>{email}</strong>.{' '}
        <button type="button" className="auth-inline-link" onClick={onChangeEmail} disabled={loading}>Alterar email</button>
      </div>

      <div className={`otp-row${shake ? ' shake' : ''}`} role="group" aria-label="Código de 6 dígitos">
        {digits.map((d, i) => (
          <input
            key={i}
            ref={el => { refs.current[i] = el }}
            className={`otp-box${error ? ' error' : ''}`}
            type="text"
            inputMode="numeric"
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            autoFocus={i === 0}
            maxLength={1}
            value={d}
            disabled={locked}
            aria-label={`Dígito ${i + 1} de ${CODE_LENGTH}`}
            onChange={e => handleChange(i, e.target.value)}
            onKeyDown={e => handleKeyDown(i, e)}
            onPaste={handlePaste}
          />
        ))}
      </div>

      {loading && (
        <div className="auth-verifying"><Loader2 size={16} className="auth-spin" /> A verificar…</div>
      )}
      {error && <div className="auth-error" role="alert">{error}</div>}

      <button
        type="button"
        className="auth-resend"
        onClick={onResend}
        disabled={resendCooldown > 0 || resendLoading || loading}
      >
        {resendLoading
          ? <><Loader2 size={16} className="auth-spin" /> A reenviar…</>
          : resendCooldown > 0 ? `Reenviar código (${resendCooldown}s)` : 'Reenviar código'}
      </button>
    </div>
  )
}
