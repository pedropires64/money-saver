import type { NextRequest } from 'next/server'
import { requireBank } from '@/lib/bank/guard'
import { endSession } from '@/lib/bank/linking'

// Remove uma ligação: termina o consentimento no banco e apaga-a. As contas
// do banco e as transações já recolhidas ficam (histórico), só sem ligação.
export async function DELETE(_req: NextRequest, ctx: RouteContext<'/api/bank/connections/[id]'>) {
  const bank = await requireBank()
  if (bank instanceof Response) return bank
  const { id } = await ctx.params
  const { data: conn } = await bank.admin.from('bank_connections').select('id').eq('id', id).eq('user_id', bank.userId).maybeSingle()
  if (!conn) return Response.json({ error: 'not_found' }, { status: 404 })
  await endSession(bank.admin, bank.cfg, id)
  await bank.admin.from('bank_connections').delete().eq('id', id)
  return Response.json({ ok: true })
}
