// Camada de autenticação — Supabase Auth com código de 6 dígitos por email
// (OTP), sem password e nunca por magic link: no iPhone, a app adicionada ao
// ecrã principal não partilha a sessão com o Safari, por isso um link aberto
// a partir do email iniciaria sessão no sítio errado. O código escreve-se
// dentro da própria app.
//
// Os componentes só conhecem estas funções (src/components/auth/,
// AuthGate, DefinicoesSheet) — nunca o cliente Supabase diretamente.

import { isAuthApiError, isAuthError, isAuthRetryableFetchError, type User } from '@supabase/supabase-js'
import { getSupabase, isSupabaseConfigured } from './supabase/client'

export interface Session {
  email: string
  // Guardado nos user_metadata do Supabase pelo fluxo "Criar conta" (ver
  // src/components/auth/SignUpStep.tsx).
  name?: string
}

export type AuthErrorCode =
  | 'invalid_email' | 'invalid_code' | 'expired_code' | 'too_many_attempts' | 'network_error'
  | 'rate_limited' | 'not_allowed' | 'unknown'

export class AuthError extends Error {
  code: AuthErrorCode
  constructor(code: AuthErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

const NETWORK_ERROR = () => new AuthError('network_error', 'Sem ligação à internet. Verifica a tua rede e tenta novamente.')

function checkOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw NETWORK_ERROR()
}

function checkConfigured() {
  if (!isSupabaseConfigured()) {
    throw new AuthError('not_allowed', 'Login indisponível: o Supabase não está configurado. Usa o modo demo.')
  }
}

type Stage = 'send-login' | 'send-signup' | 'verify'

// Traduz os erros do Supabase Auth para os AuthError que os ecrãs de login
// já sabem mostrar.
function toAuthError(err: unknown, stage: Stage): AuthError {
  if (err instanceof AuthError) return err
  if (isAuthRetryableFetchError(err)) return NETWORK_ERROR()
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return NETWORK_ERROR()

  if (isAuthApiError(err) || isAuthError(err)) {
    switch (err.code) {
      // Login com shouldCreateUser: false e email sem conta.
      case 'otp_disabled':
      case 'user_not_found':
        return new AuthError('not_allowed', 'Este email não tem acesso. Se ainda não tens conta, usa "Criar conta".')
      // "Criar conta" com os novos registos desligados no Supabase.
      case 'signup_disabled':
        return new AuthError('not_allowed', 'A criação de contas está fechada. Se já tens conta, usa "Entrar".')
      // SMTP por defeito do Supabase: só envia para membros da organização.
      case 'email_address_not_authorized':
        return new AuthError('not_allowed', 'Não é possível enviar o código para este email. Fala com quem gere a app.')
      case 'email_address_invalid':
      case 'validation_failed':
        return new AuthError('invalid_email', 'Indica um email válido.')
      case 'over_email_send_rate_limit':
        return new AuthError('rate_limited', 'Já pediste vários códigos. Espera uns minutos e tenta novamente.')
      case 'over_request_rate_limit':
        return stage === 'verify'
          ? new AuthError('too_many_attempts', 'Demasiadas tentativas. Espera uns minutos e pede um código novo.')
          : new AuthError('rate_limited', 'Demasiados pedidos. Espera uns minutos e tenta novamente.')
      // O Supabase usa o mesmo erro para código errado e código expirado.
      case 'otp_expired':
        return new AuthError('invalid_code', 'Código inválido ou expirado. Confirma o código ou pede um novo.')
    }
    if (err.status === 429) {
      return new AuthError('rate_limited', 'Demasiados pedidos. Espera uns minutos e tenta novamente.')
    }
  }
  return new AuthError('unknown', 'Não foi possível continuar. Tenta novamente.')
}

function toSession(user: User): Session {
  const name = typeof user.user_metadata?.name === 'string' ? user.user_metadata.name : undefined
  return { email: user.email ?? '', ...(name ? { name } : {}) }
}

// `signup` só no fluxo "Criar conta": é o único que pode criar um
// utilizador novo (shouldCreateUser: true) e já leva o nome para os
// user_metadata. No login, um email desconhecido dá erro not_allowed.
export async function sendCode(email: string, signup?: { name: string }): Promise<void> {
  checkOnline()
  checkConfigured()
  if (!isValidEmail(email)) {
    throw new AuthError('invalid_email', 'Indica um email válido.')
  }
  const { error } = await getSupabase().auth.signInWithOtp({
    email: normalizeEmail(email),
    options: signup
      ? { shouldCreateUser: true, data: { name: signup.name } }
      : { shouldCreateUser: false },
  })
  if (error) throw toAuthError(error, signup ? 'send-signup' : 'send-login')
}

// `profile` só vem preenchido no fluxo de "Criar conta". O nome já foi
// enviado em sendCode para um utilizador novo; aqui garante-se também o
// caso de alguém usar "Criar conta" com um email que já tinha conta.
export async function verifyCode(email: string, code: string, profile?: { name?: string }): Promise<Session> {
  checkOnline()
  checkConfigured()
  const supabase = getSupabase()
  const { data, error } = await supabase.auth.verifyOtp({
    email: normalizeEmail(email),
    token: code.trim(),
    type: 'email',
  })
  if (error) throw toAuthError(error, 'verify')
  if (!data.user) throw new AuthError('unknown', 'Não foi possível iniciar sessão. Tenta novamente.')

  let user = data.user
  const name = profile?.name?.trim()
  if (name && user.user_metadata?.name !== name) {
    const { data: updated, error: updateError } = await supabase.auth.updateUser({ data: { name } })
    // A sessão já está iniciada — falhar só a gravação do nome não deve
    // bloquear a entrada na app; fica o nome antigo (ou nenhum).
    if (!updateError && updated.user) user = updated.user
  }
  return toSession(user)
}

// Lê a sessão guardada (cookies) sem ir à rede — funciona offline, e um
// token entretanto revogado faz falhar os pedidos e dispara o SIGNED_OUT de
// onSignedOut abaixo.
export async function getSession(): Promise<Session | null> {
  if (!isSupabaseConfigured()) return null
  const { data } = await getSupabase().auth.getSession()
  return data.session ? toSession(data.session.user) : null
}

// Avisa quando a sessão termina por outra via que não o botão (token
// revogado, refresh falhado, sessão terminada noutro separador).
export function onSignedOut(callback: () => void): () => void {
  if (!isSupabaseConfigured()) return () => {}
  const { data } = getSupabase().auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT') callback()
  })
  return () => data.subscription.unsubscribe()
}

// scope 'local': termina só a sessão deste aparelho — sair no iPhone não
// tira a sessão do computador. Com 'local' o Supabase apaga a sessão do
// aparelho antes de falar com o servidor, por isso um erro aqui (ex. sem
// rede) só quer dizer que o token não foi revogado lá — a sessão neste
// aparelho terminou na mesma, e por isso não se propaga o erro.
export async function signOut(): Promise<void> {
  if (!isSupabaseConfigured()) return
  await getSupabase().auth.signOut({ scope: 'local' })
}
