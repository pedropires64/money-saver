import type { NextRequest } from 'next/server'
import { requireBank } from '@/lib/bank/guard'
import { psuHeadersFrom } from '@/lib/bank/psu'
import { runSync } from '@/lib/bank/runner'

// "Atualizar" na app: recolhe já todas as contas ligadas do utilizador.
// Leva os cabeçalhos PSU do pedido (não contam para o limite diário do
// banco); não são guardados nem registados.
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function POST(req: NextRequest) {
  const ctx = await requireBank()
  if (ctx instanceof Response) return ctx
  const s = await runSync(ctx.admin, ctx.cfg, { userId: ctx.userId, psu: psuHeadersFrom(req) })
  return Response.json(s)
}
