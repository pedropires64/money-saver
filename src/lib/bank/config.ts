import 'server-only'

// Configuração do Open Banking — tudo vem de variáveis de ambiente do
// servidor (nunca NEXT_PUBLIC_*, nunca do repositório). Ver
// docs/open-banking-setup.md.

export interface BankConfig {
  appId: string
  privateKeyPem: string
  encryptionKey: Buffer
  redirectUrl: string
}

// A chave privada pode vir com quebras de linha reais ou como "\n" (há
// painéis que só aceitam uma linha).
function readPem(raw: string): string {
  return raw.includes('\\n') ? raw.replace(/\\n/g, '\n') : raw
}

export function getBankConfig(): BankConfig | null {
  const appId = process.env.ENABLE_BANKING_APP_ID
  const pem = process.env.ENABLE_BANKING_PRIVATE_KEY
  const enc = process.env.BANK_ENCRYPTION_KEY
  const redirectUrl = process.env.BANK_REDIRECT_URL
  if (!appId || !pem || !enc || !redirectUrl) return null
  const encryptionKey = Buffer.from(enc, 'base64')
  if (encryptionKey.length !== 32) return null
  return { appId, privateKeyPem: readPem(pem), encryptionKey, redirectUrl }
}

// Beta: a ligação ao banco só existe para os utilizadores listados (ids do
// Supabase Auth, separados por vírgulas). Os outros não veem nada disto.
export function isBankUserAllowed(userId: string): boolean {
  const list = (process.env.BANK_SYNC_USER_IDS || '').split(',').map(s => s.trim()).filter(Boolean)
  return list.includes(userId)
}
