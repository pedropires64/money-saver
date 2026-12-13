import { createAdminClient } from '@/lib/supabase/admin'
import { getBankConfig } from '@/lib/bank/config'
import { currentBankUser } from '@/lib/bank/session'

// Estado do Open Banking para as Definições: se o utilizador pode usar,
// as ligações e as contas do banco (IBAN só com os 4 últimos dígitos) e
// quantas transações de cada uma já estão guardadas.
export async function GET() {
  const user = await currentBankUser()
  if (!user || !user.allowed) return Response.json({ allowed: false })
  if (!getBankConfig()) return Response.json({ allowed: true, configured: false, connections: [], accounts: [] })

  const admin = createAdminClient()
  const { data: conns } = await admin.from('bank_connections')
    .select('id, aspsp_name, aspsp_country, status, valid_until, last_error_code, created_at')
    .eq('user_id', user.userId).in('status', ['active', 'expired', 'revoked', 'error'])
    .order('created_at', { ascending: false })
  // Uma ligação falhada só interessa se for a mais recente desse banco.
  const seen = new Set<string>()
  const connections = (conns ?? []).filter(c => {
    const k = `${c.aspsp_name}|${c.aspsp_country}`
    if (c.status === 'error' && seen.has(k)) return false
    seen.add(k)
    return true
  })

  const { data: accs } = await admin.from('bank_accounts')
    .select('id, connection_id, name, iban, currency, account_id, balance_amount, balance_currency, last_synced_at, last_error_code')
    .eq('user_id', user.userId).order('created_at')
  const accounts = await Promise.all((accs ?? []).map(async a => {
    const { count } = await admin.from('bank_transactions').select('id', { count: 'exact', head: true }).eq('bank_account_id', a.id)
    return {
      id: a.id, connectionId: a.connection_id, name: a.name, ibanLast4: a.iban ? a.iban.slice(-4) : null,
      currency: a.currency, accountId: a.account_id,
      balance: a.balance_amount === null ? null : Number(a.balance_amount), balanceCurrency: a.balance_currency,
      lastSyncedAt: a.last_synced_at, lastErrorCode: a.last_error_code, txnCount: count ?? 0,
    }
  }))

  return Response.json({
    allowed: true, configured: true,
    connections: connections.map(c => ({
      id: c.id, aspspName: c.aspsp_name, country: c.aspsp_country, status: c.status,
      validUntil: c.valid_until, lastErrorCode: c.last_error_code,
    })),
    accounts,
  })
}
