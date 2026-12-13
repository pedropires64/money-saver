// Cliente para a rota /api/market-data (ver src/app/api/market-data/route.ts).
// A chave da fonte de dados (EODHD) fica só no servidor — o browser nunca lhe
// acede diretamente, só a esta rota própria.

export interface TrackedIndex {
  symbol: string   // símbolo exato na EODHD, ex. "GSPC.INDX"
  label: string
}

// Por omissão: S&P 500 e SMI como índices reais; MSCI World como o ETF
// URTH (iShares MSCI World, cotado em USD na bolsa dos EUA) — não há um
// código de índice MSCI universalmente livre, e .US está garantido em
// qualquer plano. Os códigos de Xetra/SIX não estão confirmados no plano
// gratuito: se a conta EODHD usar códigos diferentes, ajustar aqui.
export const DEFAULT_TRACKED_INDICES: TrackedIndex[] = [
  { symbol: 'GSPC.INDX', label: 'S&P 500' },
  { symbol: 'URTH.US', label: 'MSCI World' },
  { symbol: 'SMI.INDX', label: 'SMI' },
]

export interface MarketQuote {
  price: number
  changePct: number
  date: string     // data do preço (pode ser mais antiga que hoje — ver `stale`)
  stale: boolean    // true = fora da janela de cache, mas sem forma de atualizar agora
}

export interface MarketDataResult {
  configured: boolean   // false = sem EODHD_API_KEY no servidor — tudo "sem dados"
  data: Record<string, MarketQuote | null>
}

export async function fetchMarketData(symbols: string[]): Promise<MarketDataResult> {
  if (symbols.length === 0) return { configured: false, data: {} }
  try {
    const res = await fetch(`/api/market-data?symbols=${encodeURIComponent(symbols.join(','))}`)
    if (!res.ok) return { configured: false, data: {} }
    return await res.json()
  } catch {
    return { configured: false, data: {} }
  }
}
