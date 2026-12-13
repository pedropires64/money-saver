'use client'
import { Loader2 } from 'lucide-react'
import AppLogo from '@/components/AppLogo'

interface Props {
  email: string
  onEmailChange: (v: string) => void
  onSubmit: () => void
  valid: boolean
  loading: boolean
  error: string
  showDemoButton: boolean
  onDemoEnter: () => void
  onSwitchToSignUp: () => void
}

export default function EmailStep({
  email, onEmailChange, onSubmit, valid, loading, error, showDemoButton, onDemoEnter, onSwitchToSignUp,
}: Props) {
  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && valid && !loading) onSubmit()
  }

  return (
    <div className="auth-card">
      <AppLogo />
      <div className="auth-title">Iniciar sessão</div>
      <div className="auth-subtitle">Introduz o email da tua conta para receberes um código de acesso.</div>

      <label className="auth-field-label" htmlFor="auth-email">Email</label>
      <input
        id="auth-email"
        className={`auth-input${error ? ' error' : ''}`}
        type="email"
        inputMode="email"
        autoComplete="email"
        autoFocus
        disabled={loading}
        placeholder="nome@exemplo.com"
        value={email}
        onChange={e => onEmailChange(e.target.value)}
        onKeyDown={handleKeyDown}
        aria-invalid={!!error}
        aria-describedby={error ? 'auth-email-error' : undefined}
      />
      {error && <div className="auth-error" id="auth-email-error" role="alert">{error}</div>}

      <button className="ds-btn ds-btn--primary ds-btn--block auth-submit" disabled={!valid || loading} onClick={onSubmit}>
        {loading ? <Loader2 size={20} className="auth-spin" /> : 'Enviar código'}
      </button>

      {showDemoButton && (
        <button className="ds-btn ds-btn--secondary ds-btn--block auth-demo-btn" onClick={onDemoEnter} disabled={loading}>
          Entrar em modo demo
        </button>
      )}

      <div className="auth-switch">
        Não tens conta?{' '}
        <button type="button" className="auth-inline-link" onClick={onSwitchToSignUp} disabled={loading}>Criar conta</button>
      </div>
    </div>
  )
}
