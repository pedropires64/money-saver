'use client'
import { useEffect, useState } from 'react'
import { getSession, onSignedOut, Session } from '@/lib/auth'
import ExpenseTracker from './ExpenseTracker'
import LoginScreen from './auth/LoginScreen'

// undefined = ainda a ler a sessão guardada (assíncrono no Supabase) — mostra
// só o fundo, sem piscar o ecrã de login a quem já tem sessão.
export default function AuthGate() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    let active = true
    getSession()
      .then(s => { if (active) setSession(s) })
      .catch(() => { if (active) setSession(null) })
    // Sessão terminada por outra via (token revogado, refresh falhado):
    // volta ao login em vez de deixar a app a falhar pedidos.
    const unsubscribe = onSignedOut(() => setSession(null))
    return () => { active = false; unsubscribe() }
  }, [])

  if (session === undefined) return <div className="loading" aria-busy="true" />
  if (session === null) return <LoginScreen onAuthenticated={setSession} />
  return <ExpenseTracker userName={session.name} onSignOut={() => setSession(null)} />
}
