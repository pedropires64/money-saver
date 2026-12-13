'use client'
import EmailStep from '@/components/auth/EmailStep'
import SignUpStep from '@/components/auth/SignUpStep'
import CodeStep from '@/components/auth/CodeStep'
import Welcome from '@/components/Welcome'

// Pré-visualização do onboarding (só em desenvolvimento, em /design?onboarding=…).
// Os passos são os componentes reais com ações que não fazem nada: não chama
// o Supabase, não cria contas e não envia emails.
export const ONBOARDING_STEPS = ['login', 'login-erro', 'criar', 'codigo', 'codigo-erro', 'bem-vindo'] as const
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number]

const noop = () => {}

export default function OnboardingPreview({ step }: { step: OnboardingStep }) {
  if (step === 'bem-vindo') {
    return <Welcome name="Ana" onComplete={() => new Promise<void>(() => {})} onSignOut={noop} />
  }
  return (
    <div className="ds-scope ds-glow ds-glow--bleed auth-screen">
      {step === 'login' && (
        <EmailStep email="" onEmailChange={noop} onSubmit={noop} valid={false} loading={false} error=""
          showDemoButton onDemoEnter={noop} onSwitchToSignUp={noop} />
      )}
      {step === 'login-erro' && (
        <EmailStep email="ana@exemplo.com" onEmailChange={noop} onSubmit={noop} valid loading={false}
          error='Este email não tem acesso. Se ainda não tens conta, usa "Criar conta".'
          showDemoButton={false} onDemoEnter={noop} onSwitchToSignUp={noop} />
      )}
      {step === 'criar' && (
        <SignUpStep name="Ana" onNameChange={noop} email="ana@exemplo.com" onEmailChange={noop} onSubmit={noop}
          valid loading={false} error="" onSwitchToLogin={noop} />
      )}
      {(step === 'codigo' || step === 'codigo-erro') && (
        <CodeStep email="ana@exemplo.com" onChangeEmail={noop} onVerify={noop} loading={false}
          error={step === 'codigo-erro' ? 'Código inválido ou expirado. Confirma o código ou pede um novo.' : ''}
          errorCode={step === 'codigo-erro' ? 'invalid_code' : null}
          onResend={noop} resendLoading={false} resendCooldown={step === 'codigo' ? 42 : 0} />
      )}
    </div>
  )
}
