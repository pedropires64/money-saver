import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BankConfig, isBankUserAllowed } from './config'
import { PsuHeaders } from './enableBanking'
import { BankAccountRow, syncBankAccount } from './sync'

// Orquestra as recolhas de várias contas.
//
// Limite PSD2: no máximo 4 recolhas sem o utilizador presente por conta e
// por dia. Ficamos por 3 (os 3 crons do Vercel). Uma recolha pedida pelo
// utilizador com os cabeçalhos PSU não conta; sem eles (ex. IP em falta)
// conta como automática e está sujeita ao mesmo limite.
export const MAX_AUTO_PER_DAY = 3
// Uma recolha "a correr" há menos do que isto bloqueia outra na mesma conta
// (crons repetidos, dois toques em "Atualizar"); mais antiga = morreu a meio.
const RUNNING_LOCK_MS = 10 * 60 * 1000
// Entre dois "Atualizar" na mesma conta.
const MANUAL_COOLDOWN_MS = 60 * 1000

export interface RunSummary {
  accounts: number
  synced: number
  failed: number
  skipped: number
  created: number
  errorCodes: string[]
}

// Início do dia de hoje em Europe/Zurich, em ISO (UTC) — o "dia" do limite.
// Nos dois dias de mudança de hora fica 1 h desviado (usa a diferença horária
// atual); sem efeito prático, porque nenhum cron corre perto da meia-noite.
export function zurichDayStartIso(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(now)
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  const offsetMs = asUtc - Math.floor(now.getTime() / 1000) * 1000
  const midnightLocalAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'))
  return new Date(midnightLocalAsUtc - offsetMs).toISOString()
}

// Ligações cujo consentimento já passou ficam "expiradas" (sem chamar o banco).
async function expireOldConnections(admin: SupabaseClient, userId?: string) {
  let q = admin.from('bank_connections').update({ status: 'expired', last_error_code: 'CONSENT_ENDED' })
    .eq('status', 'active').lt('valid_until', new Date().toISOString())
  if (userId) q = q.eq('user_id', userId)
  await q
}

async function activeAccounts(admin: SupabaseClient, userId?: string): Promise<BankAccountRow[]> {
  let cq = admin.from('bank_connections').select('id, user_id').eq('status', 'active')
  if (userId) cq = cq.eq('user_id', userId)
  const { data: conns } = await cq
  // Beta: só utilizadores autorizados, mesmo no cron.
  const ids = (conns ?? []).filter(c => isBankUserAllowed(c.user_id)).map(c => c.id)
  if (ids.length === 0) return []
  const { data } = await admin.from('bank_accounts')
    .select('id, user_id, uid, connection_id, history_synced_at').in('connection_id', ids)
  return (data ?? []) as BankAccountRow[]
}

type Skip = 'running' | 'daily_limit' | 'cooldown' | null

async function skipReason(admin: SupabaseClient, acc: BankAccountRow, unattended: boolean): Promise<Skip> {
  const now = Date.now()
  const { data: running } = await admin.from('bank_sync_runs').select('id')
    .eq('bank_account_id', acc.id).eq('status', 'running')
    .gte('started_at', new Date(now - RUNNING_LOCK_MS).toISOString()).limit(1)
  if (running && running.length > 0) return 'running'

  if (unattended) {
    const { count } = await admin.from('bank_sync_runs').select('id', { count: 'exact', head: true })
      .eq('bank_account_id', acc.id).eq('kind', 'auto').gte('started_at', zurichDayStartIso())
    if ((count ?? 0) >= MAX_AUTO_PER_DAY) return 'daily_limit'
  } else {
    const { data: recent } = await admin.from('bank_sync_runs').select('id')
      .eq('bank_account_id', acc.id).eq('kind', 'manual')
      .gte('started_at', new Date(now - MANUAL_COOLDOWN_MS).toISOString()).limit(1)
    if (recent && recent.length > 0) return 'cooldown'
  }
  return null
}

// psu = null → recolha sem o utilizador presente (cron).
export async function runSync(admin: SupabaseClient, cfg: BankConfig, opts: { userId?: string; psu: PsuHeaders | null }): Promise<RunSummary> {
  await expireOldConnections(admin, opts.userId)
  const accounts = await activeAccounts(admin, opts.userId)
  const unattended = !opts.psu
  const summary: RunSummary = { accounts: accounts.length, synced: 0, failed: 0, skipped: 0, created: 0, errorCodes: [] }

  const endedConnections = new Set<string>()
  for (const acc of accounts) {
    if ((acc.connection_id && endedConnections.has(acc.connection_id)) || await skipReason(admin, acc, unattended)) {
      summary.skipped++
      continue
    }
    const r = await syncBankAccount(admin, cfg, acc, unattended ? 'auto' : 'manual', opts.psu)
    if (r.ok) {
      summary.synced++
      summary.created += r.created
    } else {
      summary.failed++
      if (r.errorCode && !summary.errorCodes.includes(r.errorCode)) summary.errorCodes.push(r.errorCode)
      // Sessão terminada: as outras contas da mesma ligação também vão falhar.
      if (acc.connection_id && (r.errorCode === 'EXPIRED_SESSION' || r.errorCode === 'CLOSED_SESSION' || r.errorCode === 'REVOKED_SESSION')) {
        endedConnections.add(acc.connection_id)
      }
    }
  }
  return summary
}
