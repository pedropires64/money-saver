import { RateInfo } from './types'
import { isDemoMode } from './db'

const CACHE_KEY = 'despesas:fx:eur_chf'
const FALLBACK_RATE = 0.95 // usado só se não houver cache nenhum e a rede falhar

interface Cache {
  rate: number
  date: string
}

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function readCache(): Cache | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (typeof parsed?.rate === 'number' && typeof parsed?.date === 'string') return parsed
    return null
  } catch {
    return null
  }
}

function writeCache(cache: Cache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
  } catch {
    // localStorage indisponível (ex. modo privado) — segue sem cache
  }
}

// api.frankfurter.app passou a redirecionar (301) para api.frankfurter.dev — e esse
// 301 intermédio não tem cabeçalhos CORS, o que faz o fetch falhar sempre a partir
// do browser. Usar já o domínio novo diretamente evita o redirecionamento.
async function fetchFrankfurterRate(): Promise<number> {
  const res = await fetch('https://api.frankfurter.dev/v1/latest?from=EUR&to=CHF')
  if (!res.ok) throw new Error('frankfurter fetch failed')
  const json = await res.json()
  const rate = json?.rates?.CHF
  if (typeof rate !== 'number') throw new Error('frankfurter response malformed')
  return rate
}

// Fora do modo demo as taxas vêm de /api/exchange-rate (ver
// src/app/api/exchange-rate/route.ts), partilhadas na BD entre utilizadores —
// um único pedido por abertura da app serve EUR/CHF e USD. O localStorage
// continua a guardar a última taxa recebida, como reserva para quando não há
// rede (ex. no iPhone offline). Em demo nada passa pelo servidor: vai-se
// diretamente à Frankfurter, como sempre.
interface ServerRates { date: string; eurChf: number; usdEur: number; usdChf: number }

let serverRatesPromise: Promise<ServerRates | null> | null = null

function fetchServerRates(): Promise<ServerRates | null> {
  if (!serverRatesPromise) {
    serverRatesPromise = fetch('/api/exchange-rate')
      .then(res => (res.ok ? res.json() as Promise<ServerRates> : null))
      .catch(() => null)
      .then(rates => {
        if (rates) {
          writeCache({ rate: rates.eurChf, date: rates.date })
          writeUsdCache({ eur: rates.usdEur, chf: rates.usdChf, date: rates.date })
        } else {
          serverRatesPromise = null // falhou — o próximo pedido tenta de novo
        }
        return rates
      })
  }
  return serverRatesPromise
}

// Vai buscar a taxa EUR/CHF no máximo uma vez por dia. Se houver uma taxa manual
// fixada nas definições, essa ganha sempre. Senão usa o cache de hoje se existir;
// se não existir, tenta a API; se a API falhar usa o último cache disponível
// (mesmo antigo); só cai na estimativa fixa se não houver absolutamente nada.
export async function getExchangeRate(manualRate: number | null): Promise<RateInfo> {
  const today = todayStr()

  if (manualRate != null) {
    return { rate: manualRate, date: today, source: 'manual' }
  }

  if (!isDemoMode()) {
    const server = await fetchServerRates()
    if (server) return { rate: server.eurChf, date: server.date, source: server.date === today ? 'fresh' : 'cached' }
    const cache = readCache()
    if (cache) return { rate: cache.rate, date: cache.date, source: 'cached' }
    return { rate: FALLBACK_RATE, date: today, source: 'fallback' }
  }

  const cache = readCache()
  if (cache && cache.date === today) {
    return { rate: cache.rate, date: cache.date, source: 'cached' }
  }

  try {
    const rate = await fetchFrankfurterRate()
    writeCache({ rate, date: today })
    return { rate, date: today, source: 'fresh' }
  } catch {
    if (cache) {
      return { rate: cache.rate, date: cache.date, source: 'cached' }
    }
    return { rate: FALLBACK_RATE, date: today, source: 'fallback' }
  }
}

const USD_CACHE_KEY = 'despesas:fx:usd_eur_chf'
const USD_FALLBACK = { eur: 0.92, chf: 0.80 } // só se não houver rede nem cache nenhuma

interface UsdCache { eur: number; chf: number; date: string }

function readUsdCache(): UsdCache | null {
  try {
    const raw = localStorage.getItem(USD_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (typeof parsed?.eur === 'number' && typeof parsed?.chf === 'number' && typeof parsed?.date === 'string') return parsed
    return null
  } catch {
    return null
  }
}

function writeUsdCache(cache: UsdCache) {
  try {
    localStorage.setItem(USD_CACHE_KEY, JSON.stringify(cache))
  } catch {
    // localStorage indisponível — segue sem cache
  }
}

async function fetchFrankfurterUsdRates(): Promise<{ eur: number; chf: number }> {
  const res = await fetch('https://api.frankfurter.dev/v1/latest?from=USD&to=EUR,CHF')
  if (!res.ok) throw new Error('frankfurter usd fetch failed')
  const json = await res.json()
  const eur = json?.rates?.EUR
  const chf = json?.rates?.CHF
  if (typeof eur !== 'number' || typeof chf !== 'number') throw new Error('frankfurter usd response malformed')
  return { eur, chf }
}

// Taxa USD -> EUR/CHF — só para converter preços de mercado cotados em USD
// (ETFs americanos, cripto, ver src/lib/positions.ts) para a moeda guardada
// de uma posição. Independente da taxa EUR/CHF acima (essa é a única usada
// no resto da app) e sem opção de taxa manual — não há pedido para isso.
export async function getUsdRate(target: 'EUR' | 'CHF'): Promise<number> {
  if (!isDemoMode()) {
    const server = await fetchServerRates()
    if (server) return target === 'EUR' ? server.usdEur : server.usdChf
    const cache = readUsdCache()
    if (cache) return target === 'EUR' ? cache.eur : cache.chf
    return target === 'EUR' ? USD_FALLBACK.eur : USD_FALLBACK.chf
  }

  const today = todayStr()
  const cache = readUsdCache()
  if (cache && cache.date === today) return target === 'EUR' ? cache.eur : cache.chf

  try {
    const { eur, chf } = await fetchFrankfurterUsdRates()
    writeUsdCache({ eur, chf, date: today })
    return target === 'EUR' ? eur : chf
  } catch {
    if (cache) return target === 'EUR' ? cache.eur : cache.chf
    return target === 'EUR' ? USD_FALLBACK.eur : USD_FALLBACK.chf
  }
}
