import 'server-only'
import { createSign } from 'node:crypto'
import { BankConfig } from './config'

// Cliente mínimo da API da Enable Banking (https://enablebanking.com/docs/api/reference/).
// Cada pedido leva um JWT RS256 assinado aqui com a chave privada da
// aplicação: header kid = application ID; iss = enablebanking.com,
// aud = api.enablebanking.com; validade máxima aceite 24 h (usamos 1 h e
// voltamos a assinar 5 min antes de expirar).

const API = 'https://api.enablebanking.com'
const TOKEN_TTL_S = 3600
const RESIGN_MARGIN_S = 300

let cachedToken: { appId: string; token: string; exp: number } | null = null

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url')
}

function signJwt(cfg: BankConfig): string {
  const now = Math.floor(Date.now() / 1000)
  if (cachedToken && cachedToken.appId === cfg.appId && cachedToken.exp - RESIGN_MARGIN_S > now) return cachedToken.token
  const header = { typ: 'JWT', alg: 'RS256', kid: cfg.appId }
  const payload = { iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + TOKEN_TTL_S }
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`
  const signature = createSign('RSA-SHA256').update(signingInput).sign(cfg.privateKeyPem)
  const token = `${signingInput}.${b64url(signature)}`
  cachedToken = { appId: cfg.appId, token, exp: now + TOKEN_TTL_S }
  return token
}

// Erro da API: distinguido pelo código de texto do corpo (`error`), não
// pelo estado HTTP. Nunca guardar/mostrar a mensagem (pode repetir detalhes
// do pedido) — só o estado e o código.
export class EnableBankingError extends Error {
  constructor(public status: number, public code: string | null) {
    super(`Enable Banking ${status}${code ? ` ${code}` : ''}`)
  }
  get isSessionOver(): boolean {
    return this.code === 'EXPIRED_SESSION' || this.code === 'CLOSED_SESSION' || this.code === 'REVOKED_SESSION'
  }
  get isRateLimited(): boolean {
    return this.code === 'ASPSP_RATE_LIMIT_EXCEEDED' || this.status === 429
  }
  get isWrongPeriod(): boolean {
    return this.code === 'WRONG_TRANSACTIONS_PERIOD'
  }
  get isAlreadyAuthorized(): boolean {
    return this.code === 'ALREADY_AUTHORIZED'
  }
}

export type PsuHeaders = Record<string, string>

interface RequestOpts {
  query?: Record<string, string | undefined>
  body?: unknown
  psu?: PsuHeaders | null
}

async function request<T>(cfg: BankConfig, method: string, path: string, opts: RequestOpts = {}): Promise<T> {
  const url = new URL(API + path)
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, v)
  const headers: Record<string, string> = {
    Authorization: `Bearer ${signJwt(cfg)}`,
    Accept: 'application/json',
    ...(opts.psu ?? {}),
  }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(url, {
    method, headers, cache: 'no-store',
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const text = await res.text()
  let json: unknown = null
  try { json = text ? JSON.parse(text) : null } catch { json = null }
  if (!res.ok) {
    const code = json && typeof json === 'object' && typeof (json as { error?: unknown }).error === 'string'
      ? (json as { error: string }).error : null
    throw new EnableBankingError(res.status, code)
  }
  return json as T
}

// ─── Tipos (só os campos usados) ─────────────────────────────────────────

export interface Aspsp {
  name: string
  country: string
  maximum_consent_validity?: number   // segundos
  required_psu_headers?: string[]
  psu_types?: string[]
  logo?: string
}

export interface AmountType { amount: string; currency: string }

export interface EbAccount {
  uid: string
  account_id?: { iban?: string | null; other?: unknown } | null
  identification_hash?: string | null
  name?: string | null
  details?: string | null
  product?: string | null
  currency?: string | null
  cash_account_type?: string | null
}

export interface SessionReply {
  session_id: string
  accounts: EbAccount[]
  aspsp: { name: string; country: string }
  access?: { valid_until?: string }
}

export interface EbTransaction {
  entry_reference?: string | null
  transaction_amount: AmountType
  credit_debit_indicator?: 'CRDT' | 'DBIT' | null
  status?: string | null
  booking_date?: string | null
  value_date?: string | null
  transaction_date?: string | null
  creditor?: { name?: string | null } | null
  debtor?: { name?: string | null } | null
  remittance_information?: string[] | null
  bank_transaction_code?: unknown
}

export interface TransactionsPage {
  transactions: EbTransaction[]
  continuation_key?: string | null
}

export interface BalancesReply {
  balances: Array<{ balance_amount: AmountType; balance_type?: string; reference_date?: string | null }>
}

// ─── Chamadas ────────────────────────────────────────────────────────────

export function listAspsps(cfg: BankConfig, country: string) {
  return request<{ aspsps: Aspsp[] }>(cfg, 'GET', '/aspsps', { query: { country } })
}

export function startAuth(cfg: BankConfig, body: {
  access: { valid_until: string }
  aspsp: { name: string; country: string }
  state: string
  redirect_url: string
  psu_type: 'personal'
}) {
  return request<{ url: string; authorization_id?: string }>(cfg, 'POST', '/auth', { body })
}

export function createSession(cfg: BankConfig, code: string) {
  return request<SessionReply>(cfg, 'POST', '/sessions', { body: { code } })
}

export function deleteSession(cfg: BankConfig, sessionId: string) {
  return request<{ message?: string }>(cfg, 'DELETE', `/sessions/${encodeURIComponent(sessionId)}`)
}

export function getBalances(cfg: BankConfig, uid: string, psu: PsuHeaders | null) {
  return request<BalancesReply>(cfg, 'GET', `/accounts/${encodeURIComponent(uid)}/balances`, { psu })
}

export function getTransactionsPage(cfg: BankConfig, uid: string, query: Record<string, string | undefined>, psu: PsuHeaders | null) {
  return request<TransactionsPage>(cfg, 'GET', `/accounts/${encodeURIComponent(uid)}/transactions`, { query, psu })
}
