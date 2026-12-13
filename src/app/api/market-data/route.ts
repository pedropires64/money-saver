import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

// Preços de mercado (EODHD, eodhd.com) — a chave só existe aqui (env var do
// servidor, nunca NEXT_PUBLIC_*), o browser só fala com esta rota.
//
// Com o Supabase configurado, a rota só responde a utilizadores com sessão —
// sem isso qualquer pessoa com o URL podia gastar os créditos da EODHD.
//
// Cache por símbolo: o plano gratuito da EODHD dá 20 créditos/dia e cobra 1
// crédito por símbolo mesmo em pedidos agrupados — com ~8 símbolos seguidos
// (posições + índices), uma janela curta esgotava o dia em poucas aberturas
// da app. MARKET_DATA_CACHE_MINUTES (default 360 = 6h) mantém isso dentro do
// orçamento. A cache vive na tabela market_quotes (partilhada, só acessível
// com a secret key), porque no Vercel a memória do servidor não sobrevive
// aos arranques a frio; sem SUPABASE_SECRET_KEY (ex. demo local) fica em
// memória, como antes.
interface CacheEntry { price: number; changePct: number; date: string; fetchedAt: number }
const memoryCache = new Map<string, CacheEntry>()
const CACHE_MS = (Number(process.env.MARKET_DATA_CACHE_MINUTES) || 360) * 60 * 1000

interface EodhdQuote {
  code?: string
  close?: number
  change_p?: number
  timestamp?: number
}

interface QuoteRow { symbol: string; price: number | string; change_pct: number | string; quote_date: string; fetched_at: string }

function toDateStr(timestamp: number | undefined): string {
  const d = timestamp ? new Date(timestamp * 1000) : new Date()
  return d.toISOString().slice(0, 10)
}

const hasDbCache = () => !!process.env.SUPABASE_SECRET_KEY

async function readCache(symbols: string[]): Promise<Map<string, CacheEntry>> {
  if (!hasDbCache()) return new Map(symbols.flatMap(s => (memoryCache.has(s) ? [[s, memoryCache.get(s)!]] : [])))
  const { data } = await createAdminClient().from('market_quotes').select('*').in('symbol', symbols)
  return new Map(((data || []) as QuoteRow[]).map(r => [r.symbol, {
    price: Number(r.price), changePct: Number(r.change_pct), date: r.quote_date, fetchedAt: new Date(r.fetched_at).getTime(),
  }]))
}

async function writeCache(entries: Map<string, CacheEntry>) {
  if (entries.size === 0) return
  if (!hasDbCache()) {
    entries.forEach((e, s) => memoryCache.set(s, e))
    return
  }
  await createAdminClient().from('market_quotes').upsert(Array.from(entries, ([symbol, e]) => ({
    symbol, price: e.price, change_pct: e.changePct, quote_date: e.date, fetched_at: new Date(e.fetchedAt).toISOString(),
  })))
}

export async function GET(req: NextRequest) {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const supabase = await createClient()
    const { data: auth } = await supabase.auth.getClaims()
    if (!auth?.claims) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const apiKey = process.env.EODHD_API_KEY
  const symbolsParam = req.nextUrl.searchParams.get('symbols') || ''
  // limite de 20 — mais do que isso nunca é um pedido legítimo da app
  const symbols = Array.from(new Set(symbolsParam.split(',').map(s => s.trim()).filter(Boolean))).slice(0, 20)

  if (!apiKey || symbols.length === 0) {
    return NextResponse.json({ configured: !!apiKey, data: {} })
  }

  const now = Date.now()
  const cache = await readCache(symbols).catch(() => new Map<string, CacheEntry>())
  const toFetch = symbols.filter(sym => {
    const cached = cache.get(sym)
    return !cached || now - cached.fetchedAt >= CACHE_MS
  })

  if (toFetch.length > 0) {
    const fresh = new Map<string, CacheEntry>()
    try {
      const [first, ...rest] = toFetch
      const url = new URL(`https://eodhd.com/api/real-time/${encodeURIComponent(first)}`)
      url.searchParams.set('api_token', apiKey)
      url.searchParams.set('fmt', 'json')
      if (rest.length > 0) url.searchParams.set('s', rest.join(','))
      const res = await fetch(url.toString(), { cache: 'no-store' })
      if (res.ok) {
        const json = await res.json()
        const rows: EodhdQuote[] = Array.isArray(json) ? json : [json]
        for (const row of rows) {
          if (!row.code || typeof row.close !== 'number') continue
          fresh.set(row.code, { price: row.close, changePct: row.change_p ?? 0, date: toDateStr(row.timestamp), fetchedAt: now })
        }
      }
    } catch {
      // ignora — cada símbolo cai no fallback abaixo (cache antigo ou "sem dados")
    }
    fresh.forEach((e, s) => cache.set(s, e))
    await writeCache(fresh).catch(() => {})
  }

  const data: Record<string, { price: number; changePct: number; date: string; stale: boolean } | null> = {}
  for (const sym of symbols) {
    const cached = cache.get(sym)
    data[sym] = cached ? { price: cached.price, changePct: cached.changePct, date: cached.date, stale: now - cached.fetchedAt >= CACHE_MS } : null
  }

  return NextResponse.json({ configured: true, data })
}
