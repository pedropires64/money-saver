import { BankTxn } from './types'

// Classificação dos movimentos do banco (puro, sem gravar nada) — usada pela
// caixa de revisão (src/lib/review.ts). Os padrões vêm do que os bancos
// realmente enviam (auditoria de dezembro de 2026):
//   - Revolut: carregamento com cartão = código TOPUP e texto "Top-Up by *1234"
//     (com ou sem "Apple Pay"). Outros TOPUP são pagamentos de terceiros
//     (Stripe, PayPal, reembolsos…) e continuam receitas.
//   - Caixa (sem código): o outro lado do carregamento é uma saída com
//     "CAR WAL …", "CARREGAMENTO WALLET …" ou "REVOLUT" no texto.
//   - Transferências: Revolut com código TRANSFER/EXCHANGE/TOPUP (que não seja
//     carregamento); Caixa com texto a começar por TRF/TFI/TRANSF.

// Maiúsculas, sem acentos, espaços simples.
export function normText(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toUpperCase().replace(/\s+/g, ' ').trim()
}

function fullText(b: BankTxn): string {
  return normText(`${b.counterparty ?? ''} ${b.description ?? ''}`)
}

function code(b: BankTxn): string {
  return normText(b.bankCode)
}

export function isPending(b: BankTxn): boolean {
  return normText(b.status) === 'PDNG'
}

// Carregamento da Revolut com um cartão (Apple Pay ou não): entrada.
export function isCardTopup(b: BankTxn): boolean {
  return b.amount > 0 && code(b) === 'TOPUP' && /TOP-UP BY \*/.test(normText(b.description))
}

// Saída de um banco sem códigos (Caixa) para carregar a Revolut.
export function isWalletLoad(b: BankTxn): boolean {
  if (b.amount >= 0 || code(b)) return false
  return /^(CAR WAL|CARREGAMENTO WALLET)/.test(normText(b.description)) || /REVOLUT/.test(fullText(b))
}

export function isExchange(b: BankTxn): boolean {
  return code(b) === 'EXCHANGE'
}

// Movimento com aspeto de transferência (pode ser entre contas próprias).
// Compras com cartão, levantamentos, comissões, etc. nunca são.
export function isTransferLike(b: BankTxn): boolean {
  const c = code(b)
  if (c) return (c === 'TRANSFER' || c === 'EXCHANGE' || c === 'TOPUP') && !isCardTopup(b)
  return /^(TRF|TFI|TRANSF)/.test(normText(b.description))
}

// Só letras e algarismos, separados por um espaço (ex. "Silva,  J." → "SILVA J").
function words(s: string | null | undefined): string {
  return normText(s).replace(/[^A-Z0-9]+/g, ' ').trim()
}

// Nome do titular: várias formas, uma por linha (ex. o nome completo e a
// forma abreviada que a Caixa usa). Sem maiúsculas, acentos nem espaços a mais.
export function holderForms(raw: string | null | undefined): string[] {
  return [...new Set((raw ?? '').split(/\r?\n/).map(words).filter(Boolean))]
}

// O nome do titular aparece na contraparte ou na descrição? Basta uma das
// formas: ou aparece inteira (como palavras seguidas), ou — porque a Caixa
// corta o texto ("TFI JOANA MARIA SIL") — aparecem duas das suas palavras
// com 3+ letras. Uma forma com só uma palavra comprida (ex. "J M SILVA") tem
// de aparecer inteira: um apelido solto não chega.
export function mentionsHolder(b: BankTxn, forms: string[]): boolean {
  if (forms.length === 0) return false
  const text = words(`${b.counterparty ?? ''} ${b.description ?? ''}`)
  const padded = ` ${text} `
  const set = new Set(text.split(' '))
  return forms.some(f => {
    if (padded.includes(` ${f} `)) return true
    const tokens = [...new Set(f.split(' ').filter(w => w.length >= 3 && /[A-Z]/.test(w)))]
    if (tokens.length < 2) return false
    return tokens.filter(t => set.has(t)).length >= 2
  })
}

// Regra "conta própria não ligada": o texto aparece na contraparte ou na
// descrição → transferência de/para a conta manual.
export interface OwnAccountRule {
  id: string
  pattern: string
  accountId: string              // conta manual da app (ex. Revolut RPA)
  bankAccountId: string | null   // só nesta conta do banco (null = todas)
}

export function matchOwnRule(b: BankTxn, rules: OwnAccountRule[]): OwnAccountRule | null {
  const text = fullText(b)
  for (const r of rules) {
    const p = normText(r.pattern)
    if (!p || (r.bankAccountId && r.bankAccountId !== b.bankAccountId)) continue
    if (text.includes(p)) return r
  }
  return null
}
