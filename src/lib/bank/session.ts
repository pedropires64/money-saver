import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { isBankUserAllowed } from './config'

// Utilizador da sessão (cookies) e se pode usar a ligação ao banco.
export async function currentBankUser(): Promise<{ userId: string; allowed: boolean } | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return null
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId || typeof userId !== 'string') return null
  return { userId, allowed: isBankUserAllowed(userId) }
}
