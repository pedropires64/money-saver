'use client'
import dynamic from 'next/dynamic'

// Sem SSR: a sessão vive em localStorage (só existe no browser) — sem isto,
// o primeiro render no servidor não teria como saber se há sessão, e o
// browser teria de corrigir depois (mismatch de hidratação). O resto da app
// já segue o mesmo princípio (ver os dynamic(..., {ssr:false}) em ExpenseTracker.tsx).
const AuthGate = dynamic(() => import('@/components/AuthGate'), { ssr: false })

export default function Home() {
  return <AuthGate />
}
