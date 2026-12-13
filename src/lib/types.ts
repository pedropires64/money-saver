export type Currency = 'EUR' | 'CHF'

// 'expense'/'income' contam para estatísticas/categorias/orçamento. 'adjustment'
// (ajuste manual de saldo) e 'transfer' (entre contas) NUNCA contam — só
// afetam o saldo calculado das contas envolvidas (ver src/lib/balance.ts).
export type TxnType = 'expense' | 'income' | 'adjustment' | 'transfer'

export interface Transaction {
  id: number
  desc: string
  cat: string
  amt: number    // valor original — alimenta estatísticas/categorias/orçamento, nunca é convertido/alterado por causa de uma conta
  date: string
  currency: Currency
  // Preenchido quando a transação resulta de "marcar como pago" num pagamento
  // recorrente — usado para saber se um pagamento já foi marcado (por id +
  // data prevista, nunca por texto/valor).
  recurringId?: string | null
  // null = "Sem conta" (transações antigas ou sem conta associada).
  accountId: string | null
  txnType: TxnType
  // Só quando `currency` é diferente da moeda da conta — o valor realmente
  // debitado/creditado nela (editável pelo utilizador, pode diferir de `amt`
  // convertido se o banco cobrar uma taxa diferente da taxa de câmbio da app).
  accountAmt?: number | null
  // Só em transferências (accountId = conta de origem).
  toAccountId?: string | null
  toAmt?: number | null   // valor recebido na conta de destino (pode diferir de amt se as moedas forem diferentes)
  // Só quando a conta de destino é de investimento e a transferência indicou
  // uma posição específica ("Investir") — usado para derivar o "valor investido".
  toPositionId?: string | null
  // Só na compra de um bem a partir de uma conta: transferência com
  // accountId = conta de origem, sem toAccountId e com o bem como destino
  // (o dinheiro sai da conta e passa a estar no bem).
  toAssetId?: string | null
}

export interface Account {
  id: string
  name: string
  // Deixou de ser "o saldo" — é só o saldo de partida. O saldo atual é sempre
  // calculado (ver src/lib/balance.ts: startingBalance + movimentos a partir de startDate).
  startingBalance: number
  startDate: string   // YYYY-MM-DD
  type: 'bank' | 'cash' | 'invest' | 'receive'
  currency: Currency
  // Já não é usado na interface (os ícones vêm do tipo de conta, ver
  // src/lib/iconMap.ts); mantém-se só para não perder o que está na BD.
  emoji?: string
}

export type BudgetMap = Record<string, number>

export type RateSource = 'manual' | 'fresh' | 'cached' | 'fallback'

export interface RateInfo {
  rate: number   // 1 EUR = rate CHF
  date: string    // YYYY-MM-DD a que a taxa diz respeito
  source: RateSource
}

export interface AppSettings {
  displayCurrency: Currency
  budgetCurrency: Currency
  manualRate: number | null
  // Limite mensal total (na moeda do orçamento) — independente dos orçamentos
  // por categoria, que continuam a existir; null = nunca definido.
  overallBudget: number | null
}

export type Frequency = 'monthly' | 'yearly'

export interface RecurringPayment {
  id: string
  name: string
  amt: number           // magnitude positiva — é sempre uma saída
  currency: Currency
  cat: string
  frequency: Frequency
  day: number             // 1-31
  month: number | null     // 1-12, só relevante para frequency === 'yearly'
  icon: string
  color: string
  active: boolean
  // Conta usada por "Marcar como pago" — opcional (pagamentos antigos podem não ter).
  defaultAccountId?: string | null
  // Prestação de uma dívida — as transações deste pagamento (recurringId)
  // são as prestações pagas (ver src/lib/assets.ts).
  debtId?: string | null
}

export type PositionType = 'etf' | 'stock' | 'fund' | 'pillar3a' | 'crypto' | 'other'

// Moeda de cotação do ticker num preço de mercado — pode ser diferente da
// moeda em que o valor fica guardado (currency), que é sempre EUR/CHF como
// no resto da app. Só relevante quando houver fonte de dados de mercado.
export type QuoteCurrency = Currency | 'USD'

export interface Position {
  id: string
  accountId: string   // conta de investimento "dona" desta posição
  name: string
  type: PositionType
  ticker?: string | null
  // Símbolo exato da fonte de dados de mercado (ex. "0SWE.XETRA", "BTC-USD.CC")
  // — diferente de `ticker` (rótulo mostrado ao utilizador), porque a fonte
  // de dados precisa do código completo com bolsa/sufixo. Só usado por
  // "Atualizar com o mercado" (ver src/lib/marketData.ts); null = sem fonte.
  marketSymbol?: string | null
  quoteCurrency?: QuoteCurrency | null
  currency: Currency   // moeda do valor guardado (currentValue) — nunca USD
  units?: number | null
  currentValue: number
  valueSource: 'manual' | 'market'
  lastUpdated: string   // YYYY-MM-DD
}

export interface PositionValueRecord {
  id: string
  positionId: string
  date: string
  value: number
  source: 'manual' | 'market'
}

export type AssetType = 'property' | 'vehicle' | 'watch' | 'other'

export interface Asset {
  id: string
  name: string
  type: AssetType
  currency: Currency
  purchaseValue: number
  purchaseDate: string   // YYYY-MM-DD
  // Atualizado à mão — cada atualização grava também um AssetValueRecord.
  currentValue: number
  lastUpdated: string     // YYYY-MM-DD
  notes?: string | null
}

export interface AssetValueRecord {
  id: string
  assetId: string
  date: string
  value: number
}

export type DebtType = 'mortgage' | 'car_loan' | 'other'

export interface Debt {
  id: string
  name: string
  type: DebtType
  currency: Currency
  // Ponto de partida — o valor em dívida atual é sempre calculado (ver
  // computeDebtStatus em src/lib/assets.ts), nunca guardado. Corrigir o valor
  // à mão define um novo ponto de partida (startingAmount + startDate de hoje).
  startingAmount: number
  startDate: string   // YYYY-MM-DD
  monthlyPayment?: number | null
  // TAN em % (ex. 3.2). null = cada prestação abate por inteiro.
  annualRate?: number | null
  assetId?: string | null
}

// ─── Open Banking: caixa de revisão ───────────────────────────────────────

// Conta do banco (Enable Banking) e a conta da app a que está associada.
export interface BankAccountLink {
  id: string
  accountId: string | null
  name: string
  currency: string | null
  connectionId: string | null
  lastSyncedAt: string | null
}

// Facto do banco — só a sincronização o escreve (o browser só lê).
export interface BankTxn {
  id: string
  bankAccountId: string
  bookingDate: string      // YYYY-MM-DD
  amount: number           // com sinal: negativo = saída
  currency: string
  counterparty: string | null
  description: string | null
  bankCode: string | null
  status: string | null
}

// Decisão do utilizador sobre um movimento do banco.
export interface ReviewDecision {
  id: string
  bankTransactionId: string
  status: 'accepted' | 'ignored'
  kind: 'new' | 'matched' | 'transfer' | 'recurring' | null
  transactionId: number | null
  category: string | null
  notes: string | null
  // quando foi decidida — decisões gravadas juntas (ex. ignorar os dois lados
  // de uma transferência) têm o mesmo valor
  decidedAt: string | null
}
