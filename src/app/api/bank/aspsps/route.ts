import type { NextRequest } from 'next/server'
import { requireBank } from '@/lib/bank/guard'
import { EnableBankingError, listAspsps } from '@/lib/bank/enableBanking'

// Bancos disponíveis num país (a Revolut está em LT, mesmo com IBAN português).
export async function GET(req: NextRequest) {
  const ctx = await requireBank()
  if (ctx instanceof Response) return ctx
  const country = (req.nextUrl.searchParams.get('country') || 'PT').toUpperCase()
  if (!/^[A-Z]{2}$/.test(country)) return Response.json({ error: 'bad_country' }, { status: 400 })
  try {
    const { aspsps } = await listAspsps(ctx.cfg, country)
    const banks = aspsps
      .filter(a => !a.psu_types || a.psu_types.includes('personal'))
      .map(a => ({ name: a.name, country: a.country }))
      .sort((a, b) => a.name.localeCompare(b.name))
    return Response.json({ banks })
  } catch (e) {
    const code = e instanceof EnableBankingError ? (e.code ?? `HTTP_${e.status}`) : 'INTERNAL'
    console.warn(`[bank] aspsps code=${code}`)
    return Response.json({ error: code }, { status: 502 })
  }
}
