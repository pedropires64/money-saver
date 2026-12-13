import { AppSettings, Currency } from './types'

const SETTINGS_KEY = 'despesas:settings'
const LAST_CURRENCY_KEY = 'despesas:lastCurrency'

// budgetCurrency por omissão é CHF (pedido explícito do utilizador)
export const DEFAULT_SETTINGS: AppSettings = {
  displayCurrency: 'EUR',
  budgetCurrency: 'CHF',
  manualRate: null,
  overallBudget: null,
}

function isCurrency(v: unknown): v is Currency {
  return v === 'EUR' || v === 'CHF'
}

// Definições guardadas só neste aparelho — usado apenas em modo demo. Fora
// dele, as definições vivem em app_settings no Supabase (ver loadSettings /
// saveSettings em src/lib/db.ts), para serem iguais no telemóvel e no
// computador. O resto deste ficheiro (última moeda/conta, override do modo
// demo) são conveniências de cada aparelho e ficam sempre no localStorage.
export function loadLocalSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw)
    return {
      displayCurrency: isCurrency(parsed.displayCurrency) ? parsed.displayCurrency : DEFAULT_SETTINGS.displayCurrency,
      budgetCurrency: isCurrency(parsed.budgetCurrency) ? parsed.budgetCurrency : DEFAULT_SETTINGS.budgetCurrency,
      manualRate: typeof parsed.manualRate === 'number' ? parsed.manualRate : null,
      overallBudget: typeof parsed.overallBudget === 'number' ? parsed.overallBudget : null,
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveLocalSettings(settings: AppSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // localStorage indisponível — a preferência não persiste, mas a app continua a funcionar
  }
}

export function getLastCurrency(): Currency {
  try {
    const v = localStorage.getItem(LAST_CURRENCY_KEY)
    return isCurrency(v) ? v : 'EUR'
  } catch {
    return 'EUR'
  }
}

export function setLastCurrency(c: Currency) {
  try {
    localStorage.setItem(LAST_CURRENCY_KEY, c)
  } catch {
    // ignora
  }
}

const LAST_ACCOUNT_PREFIX = 'despesas:lastAccount:'

// Última conta usada por moeda — para pré-selecionar no passo 2 do formulário
// (ver QuickModal/Historico), um nível mais específico que getLastCurrency.
export function getLastAccountForCurrency(currency: Currency): string | null {
  try {
    return localStorage.getItem(LAST_ACCOUNT_PREFIX + currency)
  } catch {
    return null
  }
}

export function setLastAccountForCurrency(currency: Currency, accountId: string) {
  try {
    localStorage.setItem(LAST_ACCOUNT_PREFIX + currency, accountId)
  } catch {
    // ignora
  }
}


const DEMO_OVERRIDE_KEY = 'despesas:demoOverride'

// Override em runtime do modo demo (ver isDemoMode() em db.ts). null = segue o
// NEXT_PUBLIC_DEMO/NODE_ENV como até agora; true/false força explicitamente.
export function getDemoOverride(): boolean | null {
  try {
    const v = localStorage.getItem(DEMO_OVERRIDE_KEY)
    if (v === '1') return true
    if (v === '0') return false
    return null
  } catch {
    return null
  }
}

export function setDemoOverride(value: boolean | null) {
  try {
    if (value === null) localStorage.removeItem(DEMO_OVERRIDE_KEY)
    else localStorage.setItem(DEMO_OVERRIDE_KEY, value ? '1' : '0')
  } catch {
    // ignora
  }
}

// Caixa de revisão: pares "Possível transferência" que marcaste como "Não é
// transferência" (chave `${saída}+${entrada}`). Só neste aparelho — depois do
// visto a cada lado deixam de interessar.
const REJECTED_PAIRS_KEY = 'despesas:rejectedPairs'

export function getRejectedPairs(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(REJECTED_PAIRS_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function addRejectedPair(key: string): string[] {
  const next = [...new Set([...getRejectedPairs(), key])].slice(-500)
  try {
    localStorage.setItem(REJECTED_PAIRS_KEY, JSON.stringify(next))
  } catch {
    // ignora
  }
  return next
}
