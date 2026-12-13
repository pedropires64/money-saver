import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BankConfig } from './config'
import { decryptSecret, encryptSecret, randomToken, sha256Hex } from './crypto'
import { EbAccount, EnableBankingError, PsuHeaders, createSession, deleteSession, listAspsps, startAuth } from './enableBanking'
import { accountLabel } from './normalize'
import { BankAccountRow, syncBankAccount } from './sync'

// Ligação a um banco (consentimento): pedir o URL do banco, receber o
// callback, criar a sessão e guardar o session_id cifrado.

const DAY_S = 86400
const MAX_CONSENT_S = 180 * DAY_S
const DEFAULT_CONSENT_S = 90 * DAY_S
const CONSENT_MARGIN_S = 600
const STATE_TTL_MS = 30 * 60 * 1000

export class LinkError extends Error {
  constructor(public code: string) { super(code) }
}

// 1–4: escolher o banco, criar a ligação pendente (só a hash do state) e
// pedir o URL de consentimento.
export async function startLink(admin: SupabaseClient, cfg: BankConfig, userId: string, aspspName: string, country: string): Promise<string> {
  const { aspsps } = await listAspsps(cfg, country)
  const aspsp = aspsps.find(a => a.name === aspspName)
  if (!aspsp) throw new LinkError('UNKNOWN_BANK')

  const maxS = Math.min(aspsp.maximum_consent_validity || DEFAULT_CONSENT_S, MAX_CONSENT_S)
  const validUntil = new Date(Date.now() + (maxS - CONSENT_MARGIN_S) * 1000).toISOString()

  const { data: conn, error } = await admin.from('bank_connections')
    .insert({ user_id: userId, aspsp_name: aspsp.name, aspsp_country: aspsp.country, status: 'pending' })
    .select('id').single()
  if (error || !conn) throw new LinkError('DB_ERROR')

  const state = randomToken()
  await admin.from('bank_connection_secrets').insert({
    connection_id: conn.id, user_id: userId, state_hash: sha256Hex(state),
    state_expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString(),
  })

  try {
    const { url } = await startAuth(cfg, {
      access: { valid_until: validUntil },
      aspsp: { name: aspsp.name, country: aspsp.country },
      state,
      redirect_url: cfg.redirectUrl,
      psu_type: 'personal',
    })
    return url
  } catch (e) {
    const code = e instanceof EnableBankingError ? (e.code ?? `HTTP_${e.status}`) : 'INTERNAL'
    await admin.from('bank_connections').update({ status: 'error', last_error_code: code }).eq('id', conn.id)
    throw new LinkError(code)
  }
}

interface ConnRow { id: string; user_id: string; status: string; aspsp_name: string; aspsp_country: string }

export interface LinkResult {
  connectionId: string
  repeated: boolean
  accounts: number
  synced: number
}

// 5–7: callback do banco. Procura a ligação pela hash do state E pelo
// utilizador da sessão; um segundo carregamento do callback não faz nada.
export async function completeLink(
  admin: SupabaseClient, cfg: BankConfig, userId: string, code: string, state: string, psu: PsuHeaders | null,
): Promise<LinkResult> {
  const { data: secret } = await admin.from('bank_connection_secrets')
    .select('connection_id, user_id, state_expires_at').eq('state_hash', sha256Hex(state)).maybeSingle()
  if (!secret || secret.user_id !== userId) throw new LinkError('UNKNOWN_STATE')

  const { data: conn } = await admin.from('bank_connections').select('id, user_id, status, aspsp_name, aspsp_country')
    .eq('id', secret.connection_id).eq('user_id', userId).maybeSingle<ConnRow>()
  if (!conn) throw new LinkError('UNKNOWN_STATE')
  if (conn.status === 'active') return { connectionId: conn.id, repeated: true, accounts: 0, synced: 0 }
  if (secret.state_expires_at && new Date(secret.state_expires_at).getTime() < Date.now()) {
    await admin.from('bank_connections').update({ status: 'error', last_error_code: 'STATE_EXPIRED' }).eq('id', conn.id)
    throw new LinkError('STATE_EXPIRED')
  }

  // Trinco: só um pedido passa de pending a authorizing.
  const { data: claimed } = await admin.from('bank_connections').update({ status: 'authorizing' })
    .eq('id', conn.id).eq('status', 'pending').select('id')
  if (!claimed || claimed.length === 0) {
    const { data: now } = await admin.from('bank_connections').select('status').eq('id', conn.id).single()
    if (now?.status === 'active' || now?.status === 'authorizing') return { connectionId: conn.id, repeated: true, accounts: 0, synced: 0 }
    throw new LinkError('CONNECTION_NOT_PENDING')
  }

  let session
  try {
    session = await createSession(cfg, code)
  } catch (e) {
    const errCode = e instanceof EnableBankingError ? (e.code ?? `HTTP_${e.status}`) : 'INTERNAL'
    if (e instanceof EnableBankingError && e.isAlreadyAuthorized) {
      const { data: now } = await admin.from('bank_connections').select('status').eq('id', conn.id).single()
      if (now?.status === 'active') return { connectionId: conn.id, repeated: true, accounts: 0, synced: 0 }
    }
    await admin.from('bank_connections').update({ status: 'error', last_error_code: errCode }).eq('id', conn.id)
    throw new LinkError(errCode)
  }

  await admin.from('bank_connection_secrets').update({
    session_id_enc: encryptSecret(session.session_id, cfg.encryptionKey, conn.id),
    state_hash: null, state_expires_at: null,
  }).eq('connection_id', conn.id)
  await admin.from('bank_connections').update({
    status: 'active', valid_until: session.access?.valid_until ?? null,
    activated_at: new Date().toISOString(), last_error_code: null,
  }).eq('id', conn.id)

  // Contas: reencontrar pelo IBAN + moeda (ou identification_hash) para o histórico
  // e a associação à conta da app continuarem na mesma linha.
  const linked: BankAccountRow[] = []
  for (const a of session.accounts ?? []) {
    const row = await upsertBankAccount(admin, userId, conn.id, a)
    if (row) linked.push(row)
  }

  await retireOlderConnections(admin, cfg, userId, conn)

  // Primeira recolha logo a seguir (strategy=longest). Feita a pedido do
  // utilizador (callback no browser dele) — leva os cabeçalhos PSU.
  let synced = 0
  for (const acc of linked) {
    const r = await syncBankAccount(admin, cfg, acc, psu ? 'manual' : 'auto', psu)
    if (r.ok) synced++
  }
  return { connectionId: conn.id, repeated: false, accounts: linked.length, synced }
}

async function upsertBankAccount(admin: SupabaseClient, userId: string, connectionId: string, a: EbAccount): Promise<BankAccountRow | null> {
  const iban = a.account_id?.iban?.replace(/\s+/g, '').toUpperCase() || null
  const hash = a.identification_hash || null
  const facts = { uid: a.uid, connection_id: connectionId, name: accountLabel(a), currency: a.currency ?? null, iban, identification_hash: hash }

  let existing: { id: string } | null = null
  if (iban) {
    let q = admin.from('bank_accounts').select('id').eq('user_id', userId).eq('iban', iban)
    q = a.currency ? q.eq('currency', a.currency) : q.is('currency', null)
    const { data } = await q.limit(1).maybeSingle()
    existing = data
  }
  if (!existing && hash) {
    const { data } = await admin.from('bank_accounts').select('id').eq('user_id', userId).eq('identification_hash', hash).limit(1).maybeSingle()
    existing = data
  }

  const sel = 'id, user_id, uid, connection_id, history_synced_at'
  if (existing) {
    // Conta reencontrada numa nova ligação: a primeira recolha volta a ser
    // completa (o novo consentimento dá de novo o histórico longo).
    const { data } = await admin.from('bank_accounts').update({ ...facts, history_synced_at: null, last_error_code: null })
      .eq('id', existing.id).select(sel).single<BankAccountRow>()
    return data
  }
  const { data } = await admin.from('bank_accounts').insert({ ...facts, user_id: userId }).select(sel).single<BankAccountRow>()
  return data
}

// Uma ligação nova ao mesmo banco substitui as anteriores (renovar).
async function retireOlderConnections(admin: SupabaseClient, cfg: BankConfig, userId: string, conn: ConnRow) {
  const { data: older } = await admin.from('bank_connections').select('id')
    .eq('user_id', userId).eq('aspsp_name', conn.aspsp_name).eq('aspsp_country', conn.aspsp_country)
    .neq('id', conn.id).in('status', ['active', 'expired', 'revoked'])
  for (const o of older ?? []) {
    await endSession(admin, cfg, o.id)
    await admin.from('bank_connections').update({ status: 'replaced' }).eq('id', o.id)
  }
}

// Termina o consentimento na Enable Banking (melhor esforço) e apaga o
// session_id guardado.
export async function endSession(admin: SupabaseClient, cfg: BankConfig, connectionId: string) {
  const { data: secret } = await admin.from('bank_connection_secrets').select('session_id_enc').eq('connection_id', connectionId).maybeSingle()
  if (secret?.session_id_enc) {
    try {
      await deleteSession(cfg, decryptSecret(secret.session_id_enc, cfg.encryptionKey, connectionId))
    } catch (e) {
      const code = e instanceof EnableBankingError ? (e.code ?? `HTTP_${e.status}`) : 'INTERNAL'
      console.warn(`[bank] delete session code=${code}`)
    }
  }
  await admin.from('bank_connection_secrets').update({ session_id_enc: null }).eq('connection_id', connectionId)
}
