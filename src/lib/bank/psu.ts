import 'server-only'
import type { NextRequest } from 'next/server'
import { PsuHeaders } from './enableBanking'

// Cabeçalhos PSU de um pedido feito pelo utilizador ("Atualizar", ligação):
// com eles o banco não conta a recolha no limite diário de recolhas
// automáticas. São o IP e os dados do browser do utilizador — passam só para
// a Enable Banking neste pedido, nunca são guardados nem registados.
export function psuHeadersFrom(req: NextRequest): PsuHeaders | null {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || ''
  if (!ip) return null
  const map: Array<[string, string]> = [
    ['Psu-User-Agent', 'user-agent'],
    ['Psu-Referer', 'referer'],
    ['Psu-Accept', 'accept'],
    ['Psu-Accept-Charset', 'accept-charset'],
    ['Psu-Accept-Encoding', 'accept-encoding'],
    ['Psu-Accept-language', 'accept-language'],
  ]
  const out: PsuHeaders = { 'Psu-Ip-Address': ip }
  for (const [psu, h] of map) {
    const v = req.headers.get(h)
    if (v) out[psu] = v
  }
  return out
}
