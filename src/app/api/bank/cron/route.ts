import type { NextRequest } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { getBankConfig } from '@/lib/bank/config'
import { runSync } from '@/lib/bank/runner'

// Sincronização automática, chamada pelos 3 crons do Vercel (vercel.json).
// Protegida por CRON_SECRET: o Vercel envia-o em "Authorization: Bearer …".
// A entrega do cron pode falhar ou repetir-se: o runner tem trinco por conta
// e conta as recolhas automáticas do dia, por isso correr duas vezes é seguro.
export const dynamic = 'force-dynamic'
export const maxDuration = 300

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  const got = req.headers.get('authorization') ?? ''
  if (!secret) return false
  const a = Buffer.from(got)
  const b = Buffer.from(`Bearer ${secret}`)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return new Response('Unauthorized', { status: 401 })
  const cfg = getBankConfig()
  if (!cfg) return Response.json({ error: 'not_configured' }, { status: 503 })
  const s = await runSync(createAdminClient(), cfg, { psu: null })
  // Só contagens e códigos (nunca detalhes das transações).
  console.info(`[bank] cron accounts=${s.accounts} synced=${s.synced} failed=${s.failed} skipped=${s.skipped} new=${s.created} codes=${s.errorCodes.join(',') || '-'}`)
  return Response.json(s)
}
