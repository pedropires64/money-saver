'use client'
import { useEffect, useRef, useState } from 'react'
import { sendCode, verifyCode, AuthError, AuthErrorCode, Session } from '@/lib/auth'
import { isDemoMode } from '@/lib/db'
import EmailStep from './EmailStep'
import SignUpStep from './SignUpStep'
import CodeStep from './CodeStep'

type Mode = 'login' | 'signup'
type Step = 'details' | 'code'

const RESEND_COOLDOWN_S = 60
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

interface Props {
  onAuthenticated: (session: Session) => void
}

function errorMessage(err: unknown): { text: string; code: AuthErrorCode | null } {
  if (err instanceof AuthError) return { text: err.message, code: err.code }
  return { text: 'Não foi possível continuar. Tenta novamente.', code: null }
}

export default function LoginScreen({ onAuthenticated }: Props) {
  const [mode, setMode] = useState<Mode>('login')
  const [step, setStep] = useState<Step>('details')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [sendLoading, setSendLoading] = useState(false)
  const [verifyLoading, setVerifyLoading] = useState(false)
  const [resendLoading, setResendLoading] = useState(false)
  const [error, setError] = useState('')
  const [errorCode, setErrorCode] = useState<AuthErrorCode | null>(null)
  const [cooldown, setCooldown] = useState(0)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [])

  function startCooldown() {
    setCooldown(RESEND_COOLDOWN_S)
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = setInterval(() => {
      setCooldown(c => {
        if (c <= 1 && timerRef.current) { clearInterval(timerRef.current); timerRef.current = null }
        return Math.max(0, c - 1)
      })
    }, 1000)
  }

  function stopCooldown() {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null }
    setCooldown(0)
  }

  // Só "Criar conta" pode criar um utilizador novo (e leva o nome); no
  // login, um email sem conta dá erro not_allowed (ver sendCode em auth.ts).
  function signupDetails() {
    return mode === 'signup' ? { name: name.trim() } : undefined
  }

  async function handleSendCode() {
    setSendLoading(true)
    setError('')
    setErrorCode(null)
    try {
      await sendCode(email, signupDetails())
      setStep('code')
      startCooldown()
    } catch (err) {
      const { text, code } = errorMessage(err)
      setError(text)
      setErrorCode(code)
    } finally {
      setSendLoading(false)
    }
  }

  async function handleVerify(code: string) {
    setVerifyLoading(true)
    setError('')
    setErrorCode(null)
    try {
      const session = await verifyCode(email, code, mode === 'signup' ? { name: name.trim() } : undefined)
      onAuthenticated(session)
    } catch (err) {
      const { text, code: ec } = errorMessage(err)
      setError(text)
      setErrorCode(ec)
    } finally {
      setVerifyLoading(false)
    }
  }

  async function handleResend() {
    setResendLoading(true)
    setError('')
    setErrorCode(null)
    try {
      await sendCode(email, signupDetails())
      startCooldown()
    } catch (err) {
      const { text, code } = errorMessage(err)
      setError(text)
      setErrorCode(code)
    } finally {
      setResendLoading(false)
    }
  }

  function handleChangeEmail() {
    setStep('details')
    setError('')
    setErrorCode(null)
    stopCooldown()
  }

  function switchMode(next: Mode) {
    setMode(next)
    setStep('details')
    setEmail('')
    setName('')
    setError('')
    setErrorCode(null)
    stopCooldown()
  }

  function handleDemoEnter() {
    onAuthenticated({ email: 'demo' })
  }

  const detailsValid = mode === 'login'
    ? EMAIL_RE.test(email.trim())
    : name.trim().length > 0 && EMAIL_RE.test(email.trim())

  return (
    <div className="ds-scope ds-glow ds-glow--bleed auth-screen">
      {step === 'details' ? (
        mode === 'login' ? (
          <EmailStep
            email={email}
            onEmailChange={v => { setEmail(v); setError('') }}
            onSubmit={handleSendCode}
            valid={detailsValid}
            loading={sendLoading}
            error={error}
            showDemoButton={isDemoMode()}
            onDemoEnter={handleDemoEnter}
            onSwitchToSignUp={() => switchMode('signup')}
          />
        ) : (
          <SignUpStep
            name={name}
            onNameChange={setName}
            email={email}
            onEmailChange={v => { setEmail(v); setError('') }}
            onSubmit={handleSendCode}
            valid={detailsValid}
            loading={sendLoading}
            error={error}
            onSwitchToLogin={() => switchMode('login')}
          />
        )
      ) : (
        <CodeStep
          email={email}
          onChangeEmail={handleChangeEmail}
          onVerify={handleVerify}
          loading={verifyLoading}
          error={error}
          errorCode={errorCode}
          onResend={handleResend}
          resendLoading={resendLoading}
          resendCooldown={cooldown}
        />
      )}
    </div>
  )
}
