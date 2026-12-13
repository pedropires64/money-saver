// Dados de demonstração — fixos e determinísticos (sem Math.random(), sem datas
// relativas a "hoje"). Usados APENAS quando o modo demo está ativo (ver db.ts /
// isDemoMode()). Nunca são escritos no Supabase — em modo demo, db.ts nem sequer
// chama o cliente supabase, só mantém este conjunto de dados em memória.
//
// Conjunto fictício de maio a outubro de 2026, com contas em EUR e em CHF,
// para mostrar a app em várias moedas: despesas e receitas do dia a dia,
// transferências e câmbios entre contas, investimentos, bens e dívidas.

import { Account, Asset, AssetValueRecord, BankAccountLink, BankTxn, BudgetMap, Currency, Debt, Position, PositionValueRecord, RecurringPayment, TxnType } from './types'

// Antes da primeira transação demo (maio 2026) — todas contam para o saldo.
const DEMO_START_DATE = '2026-01-01'

// startingBalance calculado a partir das transações atribuídas a cada conta
// mais abaixo (INCLUINDO as transferências para posições de investimento —
// INVEST_TRANSFERS —, que saem de Neobank EUR e Banco CH), para o saldo de hoje
// dar exatamente: Banco PT 180,50 EUR, Neobank EUR 95,40, Neobank CHF
// 1830,75, Poupança 54,20, Banco CH 6400,00, Dinheiro Vivo 35,00/120,00,
// Splitwise 62,30 — nenhuma conta fica negativa. A Banco PT inclui
// também a compra do relógio (14 500,00, ASSET_PURCHASES) e as 6 prestações
// do crédito à habitação de maio a outubro (6 × 650,00, MORTGAGE_PAYMENTS). Robot Advisor/Pilar 3a têm agora
// posições (ver mais abaixo) — o startingBalance delas deixou de ser usado
// (computeAccountBalance soma as posições em vez disso), mas fica aqui como
// histórico/fallback caso as posições sejam todas apagadas.
export const DEMO_ACCOUNTS: Account[] = [
  { id: 'demo-cg', name: 'Banco PT', startingBalance: 19644.55, startDate: DEMO_START_DATE, type: 'bank', currency: 'EUR' },
  { id: 'demo-rev-eur', name: 'Neobank', startingBalance: 5395.40, startDate: DEMO_START_DATE, type: 'bank', currency: 'EUR' },
  { id: 'demo-rev-chf', name: 'Neobank', startingBalance: -1145.25, startDate: DEMO_START_DATE, type: 'bank', currency: 'CHF' },
  { id: 'demo-rpa', name: 'Poupança', startingBalance: 289.93, startDate: DEMO_START_DATE, type: 'bank', currency: 'EUR' },
  { id: 'demo-ra', name: 'Robot Advisor', startingBalance: 1280.00, startDate: DEMO_START_DATE, type: 'invest', currency: 'EUR' },
  { id: 'demo-ubs', name: 'Banco CH', startingBalance: 16756.85, startDate: DEMO_START_DATE, type: 'bank', currency: 'CHF' },
  { id: 'demo-viac', name: 'Pilar 3a', startingBalance: 650.00, startDate: DEMO_START_DATE, type: 'invest', currency: 'CHF' },
  { id: 'demo-dv-eur', name: 'Dinheiro Vivo', startingBalance: 35.00, startDate: DEMO_START_DATE, type: 'cash', currency: 'EUR' },
  { id: 'demo-dv-chf', name: 'Dinheiro Vivo', startingBalance: 120.00, startDate: DEMO_START_DATE, type: 'cash', currency: 'CHF' },
  { id: 'demo-sw', name: 'Splitwise', startingBalance: 15.35, startDate: DEMO_START_DATE, type: 'receive', currency: 'EUR' },
  { id: 'demo-cripto', name: 'Cripto', startingBalance: 0, startDate: DEMO_START_DATE, type: 'invest', currency: 'EUR', emoji: '🪙' },
]

// Posições de investimento — o "valor investido" nunca fica aqui, deriva-se
// das transferências com toPositionId (ver DEMO_TRANSACTIONS). Os ids
// (demo-pos-1..4) são atribuídos pela ordem deste array (ver db.ts); o
// histórico de valores abaixo refere-se a eles por essa mesma ordem/id.
export const DEMO_POSITIONS: Array<Omit<Position, 'id'>> = [
  { accountId: 'demo-ra', name: 'MSCI World ETF', type: 'etf', ticker: 'IWDA', quoteCurrency: 'EUR', currency: 'EUR', units: 25, currentValue: 1150.00, valueSource: 'manual', lastUpdated: '2026-10-21' },
  { accountId: 'demo-ra', name: 'S&P 500 ETF', type: 'etf', ticker: 'VUSA', quoteCurrency: 'USD', currency: 'EUR', units: 10, currentValue: 430.00, valueSource: 'manual', lastUpdated: '2026-10-21' },
  { accountId: 'demo-viac', name: 'Carteira Pilar 3a', type: 'pillar3a', ticker: null, quoteCurrency: null, currency: 'CHF', units: null, currentValue: 680.00, valueSource: 'manual', lastUpdated: '2026-10-21' },
  // marketSymbol que funciona no plano gratuito da EODHD — as outras posições
  // ficam sem marketSymbol (valor manual), porque os códigos de Xetra/SIX
  // não estão confirmados nesse plano.
  { accountId: 'demo-cripto', name: 'Bitcoin', type: 'crypto', ticker: 'BTC', marketSymbol: 'BTC-USD.CC', quoteCurrency: 'USD', currency: 'EUR', units: 0.012, currentValue: 550.00, valueSource: 'manual', lastUpdated: '2026-10-21' },
]

// Histórico de valor (6 meses, determinístico) — alimenta o gráfico de
// evolução das posições. demo-pos-1=MSCI World, 2=S&P500, 3=Pilar3a, 4=Bitcoin.
export const DEMO_POSITION_HISTORY: Array<Omit<PositionValueRecord, 'id'>> = [
  { positionId: 'demo-pos-1', date: '2026-05-15', value: 600.00, source: 'manual' },
  { positionId: 'demo-pos-1', date: '2026-06-15', value: 650.00, source: 'manual' },
  { positionId: 'demo-pos-1', date: '2026-07-15', value: 700.00, source: 'manual' },
  { positionId: 'demo-pos-1', date: '2026-08-15', value: 1050.00, source: 'manual' },
  { positionId: 'demo-pos-1', date: '2026-09-15', value: 1100.00, source: 'manual' },
  { positionId: 'demo-pos-1', date: '2026-10-21', value: 1150.00, source: 'manual' },

  { positionId: 'demo-pos-2', date: '2026-05-20', value: 500.00, source: 'manual' },
  { positionId: 'demo-pos-2', date: '2026-06-20', value: 480.00, source: 'manual' },
  { positionId: 'demo-pos-2', date: '2026-07-20', value: 460.00, source: 'manual' },
  { positionId: 'demo-pos-2', date: '2026-08-20', value: 440.00, source: 'manual' },
  { positionId: 'demo-pos-2', date: '2026-09-20', value: 420.00, source: 'manual' },
  { positionId: 'demo-pos-2', date: '2026-10-21', value: 430.00, source: 'manual' },

  { positionId: 'demo-pos-3', date: '2026-05-05', value: 650.00, source: 'manual' },
  { positionId: 'demo-pos-3', date: '2026-06-05', value: 655.00, source: 'manual' },
  { positionId: 'demo-pos-3', date: '2026-07-05', value: 662.00, source: 'manual' },
  { positionId: 'demo-pos-3', date: '2026-08-05', value: 668.00, source: 'manual' },
  { positionId: 'demo-pos-3', date: '2026-09-05', value: 674.00, source: 'manual' },
  { positionId: 'demo-pos-3', date: '2026-10-21', value: 680.00, source: 'manual' },

  { positionId: 'demo-pos-4', date: '2026-06-10', value: 600.00, source: 'manual' },
  { positionId: 'demo-pos-4', date: '2026-07-10', value: 520.00, source: 'manual' },
  { positionId: 'demo-pos-4', date: '2026-08-10', value: 480.00, source: 'manual' },
  { positionId: 'demo-pos-4', date: '2026-09-10', value: 600.00, source: 'manual' },
  { positionId: 'demo-pos-4', date: '2026-10-21', value: 550.00, source: 'manual' },
]

// Em CHF (moeda do orçamento) — calibrado para outubro ficar com uma mistura
// clara de categorias acima e abaixo do orçamento (ver checklist no resumo do chat).
export const DEMO_BUDGET: BudgetMap = {
  comida: 250,
  jantares: 150,
  cafés: 40,
  combustível: 100,
  saídas: 150,
  tabaco: 20,
  subscrições: 100,
  // inclui a prestação do crédito à habitação (650 EUR) além da renda
  casa: 2900,
  seguros: 350,
  outros: 400,
  ecom: 50,
}

// Pagamentos recorrentes de demonstração. Dia 15 tem 4 (iCloud/Telemóvel/Spotify/
// Netflix) para testar o "+N" no calendário; dia 1 tem 2 (Renda/Seguro casa).
export const DEMO_RECURRING: Array<Omit<RecurringPayment, 'id'>> = [
  { name: 'Apple iCloud', amt: 9.99, currency: 'CHF', cat: 'subscrições', frequency: 'monthly', day: 15, month: null, icon: 'cloud', color: '#378ADD', active: true, defaultAccountId: 'demo-ubs' },
  { name: 'Renda', amt: 2200, currency: 'CHF', cat: 'casa', frequency: 'monthly', day: 1, month: null, icon: 'home', color: '#D4537E', active: true, defaultAccountId: 'demo-ubs' },
  { name: 'Telemóvel (Swisscom)', amt: 45, currency: 'CHF', cat: 'subscrições', frequency: 'monthly', day: 15, month: null, icon: 'smartphone', color: '#1D9E75', active: true, defaultAccountId: 'demo-ubs' },
  { name: 'Spotify', amt: 10.99, currency: 'EUR', cat: 'subscrições', frequency: 'monthly', day: 15, month: null, icon: 'music', color: '#7F77DD', active: true, defaultAccountId: 'demo-rpa' },
  { name: 'Netflix', amt: 17.90, currency: 'CHF', cat: 'subscrições', frequency: 'monthly', day: 15, month: null, icon: 'tv', color: '#E24B4A', active: true, defaultAccountId: 'demo-ubs' },
  { name: 'Seguro do carro (PT)', amt: 320, currency: 'EUR', cat: 'seguros', frequency: 'yearly', day: 20, month: 3, icon: 'car', color: '#4C7A8C', active: true, defaultAccountId: 'demo-cg' },
  { name: 'Seguro casa (CH)', amt: 25, currency: 'CHF', cat: 'casa', frequency: 'monthly', day: 1, month: null, icon: 'shield', color: '#637074', active: true, defaultAccountId: 'demo-ubs' },
  { name: 'Ginásio', amt: 89, currency: 'CHF', cat: 'outros', frequency: 'monthly', day: 5, month: null, icon: 'dumbbell', color: '#FAC775', active: true, defaultAccountId: 'demo-ubs' },
  { name: 'Seguro de saúde (Krankenkasse)', amt: 382.50, currency: 'CHF', cat: 'seguros', frequency: 'monthly', day: 1, month: null, icon: 'heart', color: '#1D9E75', active: true, defaultAccountId: 'demo-ubs' },
  // demo-rec-10 — prestação do crédito à habitação (demo-debt-1). Maio a
  // outubro já estão pagos (MORTGAGE_PAYMENTS); novembro fica por pagar,
  // para testar "Marcar como pago" a baixar o valor em dívida.
  { name: 'Prestação crédito habitação', amt: 650, currency: 'EUR', cat: 'casa', frequency: 'monthly', day: 5, month: null, icon: 'home', color: '#637074', active: true, defaultAccountId: 'demo-cg', debtId: 'demo-debt-1' },
]

// Bens — os ids (demo-asset-1..2) seguem a ordem deste array (ver db.ts).
// O apartamento foi comprado antes do período demo (sem transação); o relógio
// foi pago a partir da Banco PT (ASSET_PURCHASES).
export const DEMO_ASSETS: Array<Omit<Asset, 'id'>> = [
  { name: 'Apartamento Lisboa', type: 'property', currency: 'EUR', purchaseValue: 185000, purchaseDate: '2019-03-15', currentValue: 245000, lastUpdated: '2026-10-15', notes: 'T2 em Arroios, arrendado desde a mudança' },
  { name: 'Relógio', type: 'watch', currency: 'EUR', purchaseValue: 14500, purchaseDate: '2026-06-20', currentValue: 13800, lastUpdated: '2026-10-20', notes: null },
]

export const DEMO_ASSET_HISTORY: Array<Omit<AssetValueRecord, 'id'>> = [
  { assetId: 'demo-asset-1', date: '2026-05-15', value: 238000 },
  { assetId: 'demo-asset-1', date: '2026-06-15', value: 239500 },
  { assetId: 'demo-asset-1', date: '2026-07-15', value: 241000 },
  { assetId: 'demo-asset-1', date: '2026-08-15', value: 241000 },
  { assetId: 'demo-asset-1', date: '2026-09-15', value: 243500 },
  { assetId: 'demo-asset-1', date: '2026-10-15', value: 245000 },

  { assetId: 'demo-asset-2', date: '2026-06-20', value: 14500 },
  { assetId: 'demo-asset-2', date: '2026-08-20', value: 14200 },
  { assetId: 'demo-asset-2', date: '2026-10-20', value: 13800 },
]

// Dívidas — demo-debt-1 é o crédito do apartamento, com TAN, pago pelo
// pagamento recorrente demo-rec-10.
export const DEMO_DEBTS: Array<Omit<Debt, 'id'>> = [
  { name: 'Crédito habitação', type: 'mortgage', currency: 'EUR', startingAmount: 142000, startDate: '2026-05-01', monthlyPayment: 650, annualRate: 3.2, assetId: 'demo-asset-1' },
]

type DemoTxnTuple = [day: number, desc: string, cat: string, amt: number, currency: Currency]

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

// Conta por omissão por categoria/moeda — splitwise e ecom/subscrições têm
// conta própria; o resto cai na conta principal de cada moeda (Banco PT
// em EUR, Banco CH em CHF).
function assignAccount(cat: string, currency: Currency): string {
  if (cat === 'splitwise') return 'demo-sw'
  if (cat === 'ecom' || cat === 'subscrições') return 'demo-rpa'
  if (cat === 'salário') return 'demo-cg'
  return currency === 'EUR' ? 'demo-cg' : 'demo-ubs'
}

function build(year: number, month: number, items: DemoTxnTuple[]) {
  return items.map(([day, desc, cat, amt, currency]) => ({
    desc,
    cat,
    amt,
    currency,
    date: `${year}-${pad(month)}-${pad(day)}`,
    accountId: assignAccount(cat, currency),
    txnType: (amt < 0 ? 'expense' : 'income') as TxnType,
  }))
}

// ---- maio 2026 — Portugal, quase tudo EUR ----
const MAIO = build(2026, 5, [
  [1, 'Salário', 'salário', 580, 'EUR'],
  [1, 'Pingo Doce', 'comida', -42.30, 'EUR'],
  [2, 'Café', 'cafés', -1.80, 'EUR'],
  [3, 'Tabaco', 'tabaco', -5, 'EUR'],
  [3, 'Anúncios', 'ecom', -3, 'EUR'],
  [4, 'Shopify', 'ecom', -11.80, 'EUR'],
  [5, 'Gasolina', 'combustível', -45, 'EUR'],
  [6, 'Jantar Praça', 'jantares', -38.50, 'EUR'],
  [7, 'Lidl', 'comida', -28.90, 'EUR'],
  [8, 'Família', 'ajudas', 60, 'EUR'],
  [8, 'Café', 'cafés', -2.10, 'EUR'],
  [9, 'Portagens', 'outros', -4.35, 'EUR'],
  [10, 'Tabaco', 'tabaco', -5, 'EUR'],
  [11, 'Mercadona', 'comida', -51.20, 'EUR'],
  [12, 'Ecom split', 'ecom', 22.40, 'EUR'],
  [12, 'Café', 'cafés', -3.60, 'EUR'],
  [13, 'Splitwise Jantar', 'splitwise', -14.75, 'EUR'],
  [14, 'Notion', 'subscrições', -18.45, 'EUR'],
  [14, 'Apple Music', 'subscrições', -11.99, 'EUR'],
  [15, 'iCloud', 'subscrições', -9.99, 'EUR'],
  [16, 'Saída Bar', 'saídas', -22, 'EUR'],
  [17, 'Tabaco', 'tabaco', -5, 'EUR'],
  [18, 'Pingo Doce', 'comida', -36.75, 'EUR'],
  [19, 'Café', 'cafés', -1.90, 'EUR'],
  [20, 'Anúncios', 'ecom', -4, 'EUR'],
  [21, 'Jantar Sushi', 'jantares', -47.20, 'EUR'],
  [22, 'Gasolina', 'combustível', -40, 'EUR'],
  [24, 'Portagens', 'outros', -25, 'EUR'],
  [25, 'Tabaco', 'tabaco', -5, 'EUR'],
  [27, 'Lidl', 'comida', -33.10, 'EUR'],
  [28, 'Acerto sócio', 'ecom', 9.50, 'EUR'],
  [29, 'Café', 'cafés', -2.40, 'EUR'],
  [30, 'Jantar Família', 'jantares', -55, 'EUR'],
])

// ---- junho 2026 — Portugal, EUR ----
const JUNHO = build(2026, 6, [
  [1, 'Salário', 'salário', 612.40, 'EUR'],
  [1, 'Renda Lisboa', 'casa', -650, 'EUR'],
  [2, 'Pingo Doce', 'comida', -39.60, 'EUR'],
  [3, 'Café', 'cafés', -2.00, 'EUR'],
  [3, 'Tabaco', 'tabaco', -5, 'EUR'],
  [4, 'Shopify', 'ecom', -6.50, 'EUR'],
  [5, 'Gasolina', 'combustível', -42, 'EUR'],
  [6, 'Jantar Amigos', 'jantares', -62.30, 'EUR'],
  [7, 'Mercadona', 'comida', -44.80, 'EUR'],
  [8, 'Família', 'ajudas', 50, 'EUR'],
  [9, 'Anúncios', 'ecom', -3.50, 'EUR'],
  [10, 'Tabaco', 'tabaco', -5, 'EUR'],
  [11, 'Café', 'cafés', -1.70, 'EUR'],
  [12, 'Lidl', 'comida', -29.95, 'EUR'],
  [13, 'Splitwise Viagem', 'splitwise', 18.20, 'EUR'],
  [14, 'Notion', 'subscrições', -18.45, 'EUR'],
  [14, 'Apple Music', 'subscrições', -11.99, 'EUR'],
  [15, 'iCloud', 'subscrições', -9.99, 'EUR'],
  [16, 'Saída Praia', 'saídas', -35, 'EUR'],
  [17, 'Tabaco', 'tabaco', -5, 'EUR'],
  [18, 'Ecom split', 'ecom', 31, 'EUR'],
  [19, 'Café', 'cafés', -2.80, 'EUR'],
  [20, 'Jantar Marisco', 'jantares', -71.40, 'EUR'],
  [21, 'Gasolina', 'combustível', -38, 'EUR'],
  [22, 'Portagens', 'outros', -5.60, 'EUR'],
  [24, 'Pingo Doce', 'comida', -41.25, 'EUR'],
  [25, 'Tabaco', 'tabaco', -5, 'EUR'],
  [27, 'Acerto sócio', 'ecom', 12.75, 'EUR'],
  [28, 'Café', 'cafés', -2.20, 'EUR'],
  [29, 'Jantar Família', 'jantares', -48.60, 'EUR'],
  [30, 'Mercadona', 'comida', -37.90, 'EUR'],
])

// ---- julho 2026 — Portugal, EUR (já a preparar a mudança) ----
const JULHO = build(2026, 7, [
  [1, 'Salário', 'salário', 598, 'EUR'],
  [1, 'Renda Lisboa', 'casa', -650, 'EUR'],
  [2, 'Pingo Doce', 'comida', -45.10, 'EUR'],
  [3, 'Café', 'cafés', -2.10, 'EUR'],
  [3, 'Tabaco', 'tabaco', -5, 'EUR'],
  [4, 'Voo Zurique (scouting)', 'outros', -186.40, 'EUR'],
  [5, 'Shopify', 'ecom', -9.20, 'EUR'],
  [6, 'Jantar Amigos', 'jantares', -58.90, 'EUR'],
  [7, 'Gasolina', 'combustível', -44, 'EUR'],
  [8, 'Família', 'ajudas', 40, 'EUR'],
  [9, 'Mercadona', 'comida', -48.35, 'EUR'],
  [10, 'Tabaco', 'tabaco', -5, 'EUR'],
  [11, 'Café', 'cafés', -1.95, 'EUR'],
  [12, 'Anúncios', 'ecom', -5, 'EUR'],
  [13, 'Lidl', 'comida', -31.60, 'EUR'],
  [14, 'Notion', 'subscrições', -18.45, 'EUR'],
  [14, 'Apple Music', 'subscrições', -11.99, 'EUR'],
  [15, 'iCloud', 'subscrições', -9.99, 'EUR'],
  [16, 'Saída Bar', 'saídas', -28, 'EUR'],
  [17, 'Tabaco', 'tabaco', -5, 'EUR'],
  [18, 'Ecom split', 'ecom', 18.90, 'EUR'],
  [19, 'Café', 'cafés', -2.30, 'EUR'],
  [20, 'Jantar Despedida', 'jantares', -82.50, 'EUR'],
  [21, 'Gasolina', 'combustível', -36, 'EUR'],
  [22, 'Portagens', 'outros', -4.80, 'EUR'],
  [23, 'Splitwise Jantar', 'splitwise', -9.40, 'EUR'],
  [25, 'Tabaco', 'tabaco', -5, 'EUR'],
  [26, 'Pingo Doce', 'comida', -40.20, 'EUR'],
  [27, 'Acerto sócio', 'ecom', 14.60, 'EUR'],
  [28, 'Café', 'cafés', -1.85, 'EUR'],
  [30, 'Caixas Mudança', 'outros', -95.50, 'EUR'],
])

// ---- agosto 2026 — mês da mudança: saldo negativo + transferência grande ----
const AGOSTO = build(2026, 8, [
  [1, 'Salário', 'salário', 605, 'EUR'],
  [1, 'Renda Lisboa (última)', 'casa', -650, 'EUR'],
  [2, 'Pingo Doce', 'comida', -38.40, 'EUR'],
  [3, 'Tabaco', 'tabaco', -5, 'EUR'],
  [3, 'Café', 'cafés', -2, 'EUR'],
  [4, 'Shopify', 'ecom', -7.80, 'EUR'],
  [5, 'Gasolina', 'combustível', -40, 'EUR'],
  [6, 'Caixas Mudança', 'outros', -120, 'EUR'],
  [7, 'Jantar Despedida', 'jantares', -95.30, 'EUR'],
  [8, 'Família', 'ajudas', 80, 'EUR'],
  [9, 'Mercadona', 'comida', -42.70, 'EUR'],
  [10, 'Transportadora Mudança', 'outros', -340, 'EUR'],
  [11, 'Tabaco', 'tabaco', -5, 'EUR'],
  [12, 'Café', 'cafés', -1.90, 'EUR'],
  [13, 'Anúncios', 'ecom', -4.50, 'EUR'],
  [14, 'Lidl', 'comida', -27.60, 'EUR'],
  [14, 'Notion', 'subscrições', -18.45, 'EUR'],
  [15, 'Apple Music', 'subscrições', -11.99, 'EUR'],
  [15, 'iCloud', 'subscrições', -9.99, 'EUR'],
  [17, 'Saída Despedida', 'saídas', -45, 'EUR'],
  [18, 'Tabaco', 'tabaco', -5, 'EUR'],
  [19, 'Ecom split', 'ecom', 20, 'EUR'],
  [20, 'Café', 'cafés', -2.20, 'EUR'],
  [21, 'Jantar Família', 'jantares', -68, 'EUR'],
  [22, 'Portagens', 'outros', -3.90, 'EUR'],
  [23, 'Gasolina', 'combustível', -38, 'EUR'],
  [24, 'Splitwise Final', 'splitwise', 25.60, 'EUR'],
  [25, 'Tabaco', 'tabaco', -5, 'EUR'],
  [26, 'Pingo Doce', 'comida', -35.80, 'EUR'],
  [27, 'Voo Zurique (definitivo)', 'outros', -210.90, 'EUR'],
  [29, 'Depósito Apartamento Zurique', 'outros', -1850.00, 'CHF'],
  [30, 'Welcome Dinner Zurique', 'jantares', -64.00, 'CHF'],
  [31, 'Café Zurique', 'cafés', -4.50, 'CHF'],
])

// Transferência grande no dia da mudança — uma única transação (não duas
// pernas sincronizadas), Neobank EUR → Neobank CHF.
const AGOSTO_TRANSFERENCIA = {
  desc: 'Câmbio EUR→CHF', cat: 'outros', amt: 3200.00, currency: 'EUR' as Currency,
  date: '2026-08-28', accountId: 'demo-rev-eur', txnType: 'transfer' as TxnType,
  toAccountId: 'demo-rev-chf', toAmt: 2976.00,
}

// Transferências para posições de investimento — é daqui que vem o "valor
// investido" de cada posição (nunca guardado, ver src/lib/positions.ts).
// Os ids das posições (demo-pos-1..4) seguem a ordem de DEMO_POSITIONS acima.
const INVEST_TRANSFERS = [
  {
    desc: 'Investir — MSCI World ETF', cat: 'outros', amt: 600.00, currency: 'EUR' as Currency,
    date: '2026-05-15', accountId: 'demo-rev-eur', txnType: 'transfer' as TxnType,
    toAccountId: 'demo-ra', toAmt: 600.00, toPositionId: 'demo-pos-1',
  },
  {
    desc: 'Investir — S&P 500 ETF', cat: 'outros', amt: 500.00, currency: 'EUR' as Currency,
    date: '2026-05-20', accountId: 'demo-rev-eur', txnType: 'transfer' as TxnType,
    toAccountId: 'demo-ra', toAmt: 500.00, toPositionId: 'demo-pos-2',
  },
  {
    desc: 'Investir — MSCI World ETF', cat: 'outros', amt: 400.00, currency: 'EUR' as Currency,
    date: '2026-08-01', accountId: 'demo-rev-eur', txnType: 'transfer' as TxnType,
    toAccountId: 'demo-ra', toAmt: 400.00, toPositionId: 'demo-pos-1',
  },
  {
    desc: 'Investir — Carteira Pilar 3a', cat: 'outros', amt: 650.00, currency: 'CHF' as Currency,
    date: '2026-05-05', accountId: 'demo-ubs', txnType: 'transfer' as TxnType,
    toAccountId: 'demo-viac', toAmt: 650.00, toPositionId: 'demo-pos-3',
  },
  {
    desc: 'Investir — Bitcoin', cat: 'outros', amt: 600.00, currency: 'EUR' as Currency,
    date: '2026-06-10', accountId: 'demo-rev-eur', txnType: 'transfer' as TxnType,
    toAccountId: 'demo-cripto', toAmt: 600.00, toPositionId: 'demo-pos-4',
  },
]

// Compra do relógio a partir da Banco PT — transferência para o bem
// (toAssetId, sem conta de destino): sai da conta, entra no Património
// como bem, não conta para estatísticas/orçamento.
const ASSET_PURCHASES = [
  {
    desc: 'Compra — Relógio', cat: 'outros', amt: 14500.00, currency: 'EUR' as Currency,
    date: '2026-06-20', accountId: 'demo-cg', txnType: 'transfer' as TxnType,
    toAccountId: null, toAmt: null, toAssetId: 'demo-asset-2',
  },
]

// Prestações pagas do crédito à habitação (demo-rec-10), maio a outubro.
const MORTGAGE_PAYMENTS = [5, 6, 7, 8, 9, 10].map(month => ({
  desc: 'Prestação crédito habitação', cat: 'casa', amt: -650.00, currency: 'EUR' as Currency,
  date: `2026-${pad(month)}-05`, accountId: 'demo-cg', txnType: 'expense' as TxnType,
  recurringId: 'demo-rec-10',
}))

// ---- setembro 2026 — Zurique, maioria CHF ----
const SETEMBRO = build(2026, 9, [
  [1, 'Salário', 'salário', 620, 'EUR'],
  [1, 'Renda Zurique', 'casa', -2200, 'CHF'],
  [2, 'Migros', 'comida', -38.60, 'CHF'],
  [2, 'Krankenkasse', 'seguros', -382.50, 'CHF'],
  [3, 'Café ZH', 'cafés', -5.20, 'CHF'],
  [3, 'Swisscom', 'subscrições', -45.00, 'CHF'],
  [4, 'ZVV Abo', 'combustível', -86.00, 'CHF'],
  [4, 'Tabaco', 'tabaco', -6.50, 'CHF'],
  [5, 'Coop', 'comida', -42.30, 'CHF'],
  [6, 'Restaurant Niederdorf', 'jantares', -68.00, 'CHF'],
  [7, 'Anúncios', 'ecom', -4.00, 'EUR'],
  [8, 'Café ZH', 'cafés', -4.80, 'CHF'],
  [9, 'Migros', 'comida', -35.90, 'CHF'],
  [10, 'Tabaco', 'tabaco', -6.50, 'CHF'],
  [11, 'Needle Bar', 'saídas', -42.00, 'CHF'],
  [12, 'Notion', 'subscrições', -18.45, 'EUR'],
  [12, 'Apple Music', 'subscrições', -11.99, 'EUR'],
  [13, 'iCloud', 'subscrições', -9.99, 'EUR'],
  [14, 'Coop', 'comida', -39.75, 'CHF'],
  [15, 'Café ZH', 'cafés', -5.40, 'CHF'],
  [16, 'SBB Bilhete', 'combustível', -24.00, 'CHF'],
  [17, 'Tabaco', 'tabaco', -6.50, 'CHF'],
  [18, 'Jantar Hiltl', 'jantares', -58.50, 'CHF'],
  [19, 'Migros', 'comida', -41.10, 'CHF'],
  [20, 'Ecom split', 'ecom', 16.00, 'EUR'],
  [21, 'Café ZH', 'cafés', -4.60, 'CHF'],
  [22, 'Saída Bar', 'saídas', -38.00, 'CHF'],
  [23, 'Gasolina Portugal (negócios)', 'combustível', -52.00, 'EUR'],
  [24, 'Coop', 'comida', -33.40, 'CHF'],
  [25, 'Tabaco', 'tabaco', -6.50, 'CHF'],
  [27, 'Jantar Amigos', 'jantares', -74.20, 'CHF'],
  [28, 'Splitwise Amigos', 'splitwise', 12.00, 'EUR'],
  [29, 'Café ZH', 'cafés', -5.00, 'CHF'],
  [30, 'Migros', 'comida', -29.80, 'CHF'],
])

// ---- outubro 2026 — Zurique, maioria CHF (inclui 0.05 e compra > 1000) ----
const OUTUBRO = build(2026, 10, [
  [1, 'Salário', 'salário', 635, 'EUR'],
  [1, 'Renda Zurique', 'casa', -2200, 'CHF'],
  [2, 'Migros', 'comida', -40.20, 'CHF'],
  [2, 'Krankenkasse', 'seguros', -382.50, 'CHF'],
  [3, 'Café ZH', 'cafés', -5.60, 'CHF'],
  [3, 'Swisscom', 'subscrições', -45.00, 'CHF'],
  [4, 'ZVV Abo', 'combustível', -86.00, 'CHF'],
  [4, 'Tabaco', 'tabaco', -6.50, 'CHF'],
  [5, 'Coop', 'comida', -37.80, 'CHF'],
  [6, 'Jantar Niederdorf', 'jantares', -72.40, 'CHF'],
  [7, 'Anúncios', 'ecom', -3.50, 'EUR'],
  [8, 'Café ZH', 'cafés', -4.90, 'CHF'],
  [9, 'Migros', 'comida', -34.60, 'CHF'],
  [10, 'Tabaco', 'tabaco', -6.50, 'CHF'],
  [11, 'Needle Bar', 'saídas', -40.00, 'CHF'],
  [12, 'Notion', 'subscrições', -18.45, 'EUR'],
  [12, 'Apple Music', 'subscrições', -11.99, 'EUR'],
  [13, 'iCloud', 'subscrições', -9.99, 'EUR'],
  [14, 'Coop', 'comida', -36.25, 'CHF'],
  [15, 'Juros Neobank', 'outros', 0.05, 'CHF'],
  [16, 'SBB Bilhete', 'combustível', -22.00, 'CHF'],
  [17, 'Tabaco', 'tabaco', -6.50, 'CHF'],
  [18, 'Jantar Hiltl', 'jantares', -61.80, 'CHF'],
  [19, 'Migros', 'comida', -38.90, 'CHF'],
  [20, 'Ecom split', 'ecom', 14.50, 'EUR'],
  [21, 'Café ZH', 'cafés', -5.10, 'CHF'],
  [22, 'Saída Bar', 'saídas', -36.00, 'CHF'],
  [23, 'Gasolina Portugal (negócios)', 'combustível', -55.00, 'EUR'],
  [24, 'Coop', 'comida', -31.70, 'CHF'],
  [25, 'Tabaco', 'tabaco', -6.50, 'CHF'],
  [27, 'Jantar Amigos', 'jantares', -69.50, 'CHF'],
  [28, 'Splitwise Amigos', 'splitwise', 15.30, 'EUR'],
  [29, 'Café ZH', 'cafés', -4.70, 'CHF'],
  [30, 'Migros', 'comida', -27.40, 'CHF'],
  [31, 'Grande Compra Mobília', 'outros', -1240.00, 'CHF'],
])

export const DEMO_TRANSACTIONS = [
  ...MAIO,
  ...JUNHO,
  ...JULHO,
  ...AGOSTO,
  AGOSTO_TRANSFERENCIA,
  ...SETEMBRO,
  ...OUTUBRO,
  ...INVEST_TRANSFERS,
  ...ASSET_PURCHASES,
  ...MORTGAGE_PAYMENTS,
]

// ─── Open Banking (caixa de revisão) ─────────────────────────────────────
// Contas do banco associadas a contas demo e alguns movimentos para testar a
// caixa sem banco: um "já registado" (Migros de 30/10, registado à mão), um
// pagamento recorrente vencido (Ginásio, dia 5), um par de transferência
// Neobank EUR → CHF (câmbio) e três movimentos novos.
export const DEMO_BANK_ACCOUNTS: BankAccountLink[] = [
  { id: 'demo-bank-ubs', accountId: 'demo-ubs', name: 'Conta privada', currency: 'CHF', connectionId: null, lastSyncedAt: null },
  { id: 'demo-bank-rev-eur', accountId: 'demo-rev-eur', name: 'Conta', currency: 'EUR', connectionId: null, lastSyncedAt: null },
  { id: 'demo-bank-rev-chf', accountId: 'demo-rev-chf', name: 'Conta', currency: 'CHF', connectionId: null, lastSyncedAt: null },
]

export const DEMO_BANK_TXNS: BankTxn[] = [
  { id: 'demo-bt-1', bankAccountId: 'demo-bank-ubs', bookingDate: '2026-10-31', amount: -27.40, currency: 'CHF', counterparty: 'MIGROS ZUERICH HB', description: null, bankCode: 'CARD_PAYMENT', status: 'BOOK' },
  { id: 'demo-bt-2', bankAccountId: 'demo-bank-ubs', bookingDate: '2026-11-05', amount: -89.00, currency: 'CHF', counterparty: 'FITNESSPARK ZUERICH', description: 'Abo November', bankCode: null, status: 'BOOK' },
  { id: 'demo-bt-3', bankAccountId: 'demo-bank-rev-eur', bookingDate: '2026-11-03', amount: -500.00, currency: 'EUR', counterparty: null, description: 'Exchanged to CHF', bankCode: 'EXCHANGE', status: 'BOOK' },
  { id: 'demo-bt-4', bankAccountId: 'demo-bank-rev-chf', bookingDate: '2026-11-03', amount: 466.10, currency: 'CHF', counterparty: null, description: 'Exchanged from EUR', bankCode: 'EXCHANGE', status: 'BOOK' },
  { id: 'demo-bt-5', bankAccountId: 'demo-bank-ubs', bookingDate: '2026-11-07', amount: -64.80, currency: 'CHF', counterparty: 'COOP CITY ZUERICH', description: null, bankCode: null, status: 'BOOK' },
  { id: 'demo-bt-6', bankAccountId: 'demo-bank-rev-eur', bookingDate: '2026-11-08', amount: -12.99, currency: 'EUR', counterparty: 'Amazon', description: null, bankCode: 'CARD_PAYMENT', status: 'BOOK' },
  { id: 'demo-bt-7', bankAccountId: 'demo-bank-rev-chf', bookingDate: '2026-11-09', amount: 150.00, currency: 'CHF', counterparty: 'Maria Silva', description: 'Jantar', bankCode: 'TRANSFER', status: 'BOOK' },
]
