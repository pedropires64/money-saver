import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import { BankConfig, getBankConfig } from './config'
import { currentBankUser } from './session'

export interface BankContext { userId: string; cfg: BankConfig; admin: SupabaseClient }

// Todas as rotas do banco: sessão iniciada, utilizador autorizado no beta e
// configuração completa no servidor. Devolve a resposta de erro quando não.
export async function requireBank(): Promise<BankContext | Response> {
  const user = await currentBankUser()
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 })
  if (!user.allowed) return Response.json({ error: 'forbidden' }, { status: 403 })
  const cfg = getBankConfig()
  if (!cfg) return Response.json({ error: 'not_configured' }, { status: 503 })
  return { userId: user.userId, cfg, admin: createAdminClient() }
}
