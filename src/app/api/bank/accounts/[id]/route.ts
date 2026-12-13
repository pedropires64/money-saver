import type { NextRequest } from 'next/server'
import { requireBank } from '@/lib/bank/guard'

// Associa uma conta do banco a uma conta da app (ou desassocia, com null).
export async function PATCH(req: NextRequest, ctx: RouteContext<'/api/bank/accounts/[id]'>) {
  const bank = await requireBank()
  if (bank instanceof Response) return bank
  const { id } = await ctx.params
  const body = await req.json().catch(() => null) as { accountId?: unknown } | null
  const accountId = body?.accountId === null ? null : typeof body?.accountId === 'string' ? body.accountId : undefined
  if (accountId === undefined) return Response.json({ error: 'bad_request' }, { status: 400 })

  if (accountId) {
    // A conta da app tem de ser deste utilizador (a foreign key composta
    // também o garante).
    const { data: acc } = await bank.admin.from('accounts').select('id').eq('id', accountId).eq('user_id', bank.userId).maybeSingle()
    if (!acc) return Response.json({ error: 'unknown_account' }, { status: 404 })
  }
  const { data, error } = await bank.admin.from('bank_accounts').update({ account_id: accountId })
    .eq('id', id).eq('user_id', bank.userId).select('id')
  if (error || !data || data.length === 0) return Response.json({ error: 'not_found' }, { status: 404 })
  return Response.json({ ok: true })
}
