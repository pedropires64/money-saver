import { requireBank } from '@/lib/bank/guard'
import { LinkError, startLink } from '@/lib/bank/linking'

// Inicia a ligação (ou a renovação) a um banco e devolve o URL do banco.
export async function POST(req: Request) {
  const ctx = await requireBank()
  if (ctx instanceof Response) return ctx
  const body = await req.json().catch(() => null) as { aspspName?: unknown; country?: unknown } | null
  const aspspName = typeof body?.aspspName === 'string' ? body.aspspName : ''
  const country = typeof body?.country === 'string' ? body.country.toUpperCase() : ''
  if (!aspspName || !/^[A-Z]{2}$/.test(country)) return Response.json({ error: 'bad_request' }, { status: 400 })
  try {
    const url = await startLink(ctx.admin, ctx.cfg, ctx.userId, aspspName, country)
    return Response.json({ url })
  } catch (e) {
    const code = e instanceof LinkError ? e.code : 'INTERNAL'
    console.warn(`[bank] connect code=${code}`)
    return Response.json({ error: code }, { status: 502 })
  }
}
