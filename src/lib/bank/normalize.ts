import 'server-only'
import { sha256Hex } from './crypto'
import { EbAccount, EbTransaction } from './enableBanking'

// JSON do banco → linhas de bank_transactions. Não inventar campos: só se
// usa o que os bancos realmente enviam, e cada banco envia campos diferentes
// (há bancos sem nome da contraparte, por exemplo).

export interface BankTxnRow {
  identity_key: string
  entry_reference: string | null
  booking_date: string
  value_date: string | null
  amount: number
  currency: string
  counterparty: string | null
  description: string | null
  bank_code: string | null
  status: string | null
}

function clean(s: string | null | undefined): string | null {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  return t || null
}

// bank_transaction_code pode vir como texto ou como objeto
// ({ description, code, sub_code }); a Revolut usa valores como
// CARD_PAYMENT, TRANSFER, EXCHANGE.
function bankCode(raw: unknown): string | null {
  if (typeof raw === 'string') return clean(raw)
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>
    for (const k of ['description', 'code', 'sub_code']) {
      if (typeof o[k] === 'string' && clean(o[k] as string)) return clean(o[k] as string)
    }
  }
  return null
}

// Normaliza uma recolha inteira (todas as páginas, pela ordem do banco):
// o índice de ocorrência da impressão digital conta dentro da recolha, e as
// janelas cobrem sempre dias inteiros, por isso fica estável entre recolhas.
export function normalizeTransactions(txns: EbTransaction[]): BankTxnRow[] {
  const seen = new Map<string, number>()
  const out: BankTxnRow[] = []
  for (const t of txns) {
    const date = t.booking_date || t.value_date || t.transaction_date
    const amt = Number(t.transaction_amount?.amount)
    if (!date || !Number.isFinite(amt)) continue
    const signed = Math.round((t.credit_debit_indicator === 'DBIT' ? -Math.abs(amt) : Math.abs(amt)) * 100) / 100
    const currency = t.transaction_amount.currency
    const counterparty = clean(t.credit_debit_indicator === 'DBIT' ? t.creditor?.name : t.debtor?.name)
    const description = clean((t.remittance_information ?? []).join(' '))
    const code = bankCode(t.bank_transaction_code)
    const ref = clean(t.entry_reference)
    let key: string
    if (ref) {
      key = `ref:${ref}`
    } else {
      const fp = sha256Hex([date, signed.toFixed(2), currency, counterparty ?? '', description ?? '', code ?? ''].join('|'))
      const n = seen.get(fp) ?? 0
      seen.set(fp, n + 1)
      key = `fp:${fp}:${n}`
    }
    out.push({
      identity_key: key, entry_reference: ref, booking_date: date, value_date: t.value_date ?? null,
      amount: signed, currency, counterparty, description, bank_code: code, status: t.status ?? null,
    })
  }
  return out
}

// Nome de uma conta: `product`, senão `details` (se não repetir o nome do
// titular), senão só "Conta" (a interface junta os 4 últimos dígitos do IBAN
// e a moeda).
export function accountLabel(a: EbAccount): string {
  const product = clean(a.product)
  if (product) return product
  const details = clean(a.details)
  if (details && details !== clean(a.name)) return details
  return 'Conta'
}
