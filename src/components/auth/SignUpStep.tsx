'use client'
import { Loader2 } from 'lucide-react'
import AppLogo from '@/components/AppLogo'

interface Props {
  name: string
  onNameChange: (v: string) => void
  email: string
  onEmailChange: (v: string) => void
  onSubmit: () => void
  valid: boolean
  loading: boolean
  error: string
  onSwitchToLogin: () => void
}

export default function SignUpStep({
  name, onNameChange, email, onEmailChange, onSubmit, valid, loading, error, onSwitchToLogin,
}: Props) {
  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && valid && !loading) onSubmit()
  }

  return (
    <div className="auth-card">
      <AppLogo />
      <div className="auth-title">Criar conta</div>
      <div className="auth-subtitle">Indica o teu nome e email — enviamos-te um código de acesso, sem password.</div>

      <label className="auth-field-label" htmlFor="auth-name">Nome</label>
      <input
        id="auth-name"
        className="auth-input"
        type="text"
        autoComplete="name"
        autoFocus
        disabled={loading}
        placeholder="O teu nome"
        value={name}
        onChange={e => onNameChange(e.target.value)}
        onKeyDown={handleKeyDown}
      />

      <label className="auth-field-label auth-field-label--next" htmlFor="auth-signup-email">Email</label>
      <input
        id="auth-signup-email"
        className={`auth-input${error ? ' error' : ''}`}
        type="email"
        inputMode="email"
        autoComplete="email"
        disabled={loading}
        placeholder="nome@exemplo.com"
        value={email}
        onChange={e => onEmailChange(e.target.value)}
        onKeyDown={handleKeyDown}
        aria-invalid={!!error}
        aria-describedby={error ? 'auth-signup-email-error' : undefined}
      />
      {error && <div className="auth-error" id="auth-signup-email-error" role="alert">{error}</div>}

      <button className="ds-btn ds-btn--primary ds-btn--block auth-submit" disabled={!valid || loading} onClick={onSubmit}>
        {loading ? <Loader2 size={20} className="auth-spin" /> : 'Enviar código'}
      </button>

      <div className="auth-switch">
        Já tens conta?{' '}
        <button type="button" className="auth-inline-link" onClick={onSwitchToLogin} disabled={loading}>Iniciar sessão</button>
      </div>
    </div>
  )
}
