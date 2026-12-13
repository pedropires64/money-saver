import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

// Taxas de câmbio do dia (api.frankfurter.dev), partilhadas entre
// utilizadores na tabela exchange_rates: qualquer utilizador autenticado lê
// (RLS), só esta rota escreve (secret key). A primeira abertura da app em
// cada dia vai buscar à Frankfurter e grava; as seguintes leem da BD.
//
// Resposta: { date, eurChf, usdEur, usdChf } — `date` é o dia em que a taxa
// foi buscada (pode ser anterior a hoje se a Frankfurter falhar e houver só
// uma taxa antiga guardada).

const PAIRS = [
  { base: 'EUR', quote: 'CHF', key: 'eurChf' },
  { base: 'USD', quote: 'EUR', key: 'usdEur' },
  { base: 'USD', quote: 'CHF', key: 'usdChf' },
] as const

type RateKey = (typeof PAIRS)[number]['key']
type Rates = Record<RateKey, number>
interface RateRow { date: string; base: string; quote: string; rate: number | string }

// "Hoje" no fuso da app (Suíça/Portugal estão a ≤1h) — en-CA dá YYYY-MM-DD.
function todayStr(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date())
}

function ratesFromRows(rows: RateRow[]): Rates | null {
  const out: Partial<Rates> = {}
  for (const p of PAIRS) {
    const row = rows.find(r => r.base === p.base && r.quote === p.quote)
    if (!row) return null
    out[p.key] = Number(row.rate)
  }
  return out as Rates
}

async function fetchFrankfurter(): Promise<Rates> {
  const [eurRes, usdRes] = await Promise.all([
    fetch('https://api.frankfurter.dev/v1/latest?from=EUR&to=CHF', { cache: 'no-store' }),
    fetch('https://api.frankfurter.dev/v1/latest?from=USD&to=EUR,CHF', { cache: 'no-store' }),
  ])
  if (!eurRes.ok || !usdRes.ok) throw new Error('frankfurter fetch failed')
  const eur = await eurRes.json()
  const usd = await usdRes.json()
  const rates = { eurChf: eur?.rates?.CHF, usdEur: usd?.rates?.EUR, usdChf: usd?.rates?.CHF }
  if (Object.values(rates).some(v => typeof v !== 'number' || v <= 0)) throw new Error('frankfurter response malformed')
  return rates as Rates
}

export async function GET() {
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getClaims()
  if (!auth?.claims) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const today = todayStr()

  const { data: todayRows } = await supabase.from('exchange_rates').select('date, base, quote, rate').eq('date', today)
  const cached = ratesFromRows((todayRows || []) as RateRow[])
  if (cached) return NextResponse.json({ date: today, ...cached })

  try {
    const fresh = await fetchFrankfurter()
    // Sem secret key no servidor a taxa continua a ser devolvida, só não
    // fica guardada para os pedidos seguintes.
    if (process.env.SUPABASE_SECRET_KEY) {
      await createAdminClient()
        .from('exchange_rates')
        .upsert(PAIRS.map(p => ({ date: today, base: p.base, quote: p.quote, rate: fresh[p.key], fetched_at: new Date().toISOString() })))
    }
    return NextResponse.json({ date: today, ...fresh })
  } catch {
    // Frankfurter em baixo — usa o último dia guardado com os 3 pares.
    const { data: recent } = await supabase
      .from('exchange_rates')
      .select('date, base, quote, rate')
      .order('date', { ascending: false })
      .limit(30)
    const rows = (recent || []) as RateRow[]
    for (const date of Array.from(new Set(rows.map(r => r.date)))) {
      const rates = ratesFromRows(rows.filter(r => r.date === date))
      if (rates) return NextResponse.json({ date, ...rates })
    }
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }
}
