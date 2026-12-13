import type { Metadata, Viewport } from 'next'
import { notFound } from 'next/navigation'
import { Inter, Manrope } from 'next/font/google'
import DesignPreview from '@/components/design/DesignPreview'
import OnboardingPreview, { type OnboardingStep } from '@/components/design/OnboardingPreview'

// Lista aqui (e não importada do componente cliente): um componente de servidor
// não pode usar valores de um módulo 'use client'.
const ONBOARDING_STEPS: readonly string[] = ['login', 'login-erro', 'criar', 'codigo', 'codigo-erro', 'bem-vindo']

// Pré-visualização do design system — só em desenvolvimento. Em produção
// devolve 404 e não aparece em nenhuma navegação da app.

// Fontes candidatas (a Geist já é carregada em layout.tsx). next/font
// descarrega-as no build e serve-as com a app: o browser não pede nada à Google.
const inter = Inter({ subsets: ['latin'], variable: '--font-ds-inter', display: 'swap' })
const manrope = Manrope({ subsets: ['latin'], variable: '--font-ds-manrope', display: 'swap' })

export const metadata: Metadata = {
  title: 'Design system — Money Saver',
  robots: { index: false, follow: false },
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F6F5F1' },
    { media: '(prefers-color-scheme: dark)', color: '#000000' },
  ],
}

export default async function DesignPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  if (process.env.NODE_ENV === 'production') notFound()
  // /design?onboarding=login|login-erro|criar|codigo|codigo-erro|bem-vindo: um passo do onboarding em ecrã inteiro
  const step = (await searchParams).onboarding
  if (typeof step === 'string' && ONBOARDING_STEPS.includes(step)) {
    return <OnboardingPreview step={step as OnboardingStep} />
  }
  return (
    <div className={`${inter.variable} ${manrope.variable}`}>
      <DesignPreview />
    </div>
  )
}
