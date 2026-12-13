import { describe, expect, it } from 'vitest'
import { BankTxn } from './types'
import { holderForms, isCardTopup, isTransferLike, isWalletLoad, matchOwnRule, mentionsHolder } from './bankRules'
import { INCREMENTAL_OVERLAP_DAYS, incrementalDateFrom, vanishedPending } from './bank/window'

const b = (p: Partial<BankTxn>): BankTxn => ({
  id: 'x', bankAccountId: 'acc', bookingDate: '2026-11-10', amount: 10, currency: 'EUR',
  counterparty: null, description: null, bankCode: null, status: 'BOOK', ...p,
})

describe('classificação dos movimentos', () => {
  it('carregamento Revolut: só TOPUP com "Top-Up by *"', () => {
    expect(isCardTopup(b({ bankCode: 'TOPUP', description: 'Apple Pay Top-Up by *1234' }))).toBe(true)
    expect(isCardTopup(b({ bankCode: 'TOPUP', description: 'Top-Up by *9876' }))).toBe(true)
    expect(isCardTopup(b({ bankCode: 'TOPUP', description: 'SHOPIFY Payment from Stripe' }))).toBe(false)
    expect(isCardTopup(b({ bankCode: 'TOPUP', description: 'From Robo portfolio' }))).toBe(false)
  })

  it('lado da Caixa: CAR WAL, CARREGAMENTO WALLET ou REVOLUT, só saídas sem código', () => {
    for (const d of ['CAR WAL CRT DEB REVOL', 'CARREGAMENTO WALLET C', 'CAR WAL REVOLUT 12', 'PAG REVOLUT LTD']) {
      expect(isWalletLoad(b({ amount: -10, description: d }))).toBe(true)
    }
    expect(isWalletLoad(b({ amount: 10, description: 'CAR WAL REVOLUT' }))).toBe(false)
    expect(isWalletLoad(b({ amount: -10, bankCode: 'TRANSFER', description: 'Sent from Revolut To X' }))).toBe(false)
    expect(isWalletLoad(b({ amount: -10, description: 'COMPRA CONTINENTE' }))).toBe(false)
  })

  it('aspeto de transferência', () => {
    expect(isTransferLike(b({ bankCode: 'TRANSFER' }))).toBe(true)
    expect(isTransferLike(b({ bankCode: 'CARD_PAYMENT' }))).toBe(false)
    expect(isTransferLike(b({ bankCode: 'TOPUP', description: 'Apple Pay Top-Up by *1' }))).toBe(false)
    expect(isTransferLike(b({ description: 'TFI ANA LOPES' }))).toBe(true)
    expect(isTransferLike(b({ description: 'TRF MBWAY 123' }))).toBe(true)
    expect(isTransferLike(b({ description: 'COMPRA LOJA' }))).toBe(false)
  })

  it('nome do titular: duas palavras, sem acentos, com o texto cortado da Caixa', () => {
    const t = holderForms('Joana María Silva')
    expect(mentionsHolder(b({ description: 'TFI JOANA MARIA SIL' }), t)).toBe(true)
    expect(mentionsHolder(b({ counterparty: 'Joana Silva' }), t)).toBe(true)
    expect(mentionsHolder(b({ description: 'TFI JOANA FERREIRA' }), t)).toBe(false)
    expect(mentionsHolder(b({ description: 'TFI JOANA MARIA SILVA' }), [])).toBe(false)
  })

  it('nome do titular: várias formas, uma por linha, sem maiúsculas, acentos nem espaços a mais', () => {
    const forms = holderForms('  Joana   María Silva \n\nJ M  SILVA\r\nj m silva')
    expect(forms).toEqual(['JOANA MARIA SILVA', 'J M SILVA'])
    // forma abreviada inteira, mesmo com só uma palavra de 3+ letras
    expect(mentionsHolder(b({ description: 'TRF J.M. SILVA' }), forms)).toBe(true)
    expect(mentionsHolder(b({ description: 'TRF   j m   silva lda' }), forms)).toBe(true)
    // a forma abreviada não serve de desculpa para um apelido solto
    expect(mentionsHolder(b({ description: 'TFI RUI SILVA' }), forms)).toBe(false)
    // a forma completa continua a valer
    expect(mentionsHolder(b({ counterparty: 'JOANA MARIA SILVA' }), forms)).toBe(true)
  })

  it('regras de conta própria: contém o texto, sem acentos, na conta do banco indicada', () => {
    const rules = [{ id: 'r', pattern: 'Fundos Monetários Flexíveis', accountId: 'rpa', bankAccountId: 'acc' }]
    expect(matchOwnRule(b({ description: 'To Fundos Monetarios Flexiveis' }), rules)?.id).toBe('r')
    expect(matchOwnRule(b({ description: 'Pagamento From Fundos Monetários Flexíveis' }), rules)?.id).toBe('r')
    expect(matchOwnRule(b({ bankAccountId: 'outra', description: 'To Fundos Monetários Flexíveis' }), rules)).toBeNull()
    expect(matchOwnRule(b({ description: 'To Ana' }), rules)).toBeNull()
  })
})

describe('E — janela da recolha incremental', () => {
  it('pede a partir de 7 dias antes da última data conhecida', () => {
    expect(INCREMENTAL_OVERLAP_DAYS).toBe(7)
    expect(incrementalDateFrom('2026-11-20', new Date('2026-12-04T10:00:00Z'))).toBe('2026-11-13')
    expect(incrementalDateFrom('2026-03-03', new Date())).toBe('2026-02-24')
  })

  it('sem movimentos guardados: últimos 30 dias', () => {
    expect(incrementalDateFrom(null, new Date('2026-12-04T10:00:00Z'))).toBe('2026-11-04')
  })
})

describe('D — pendentes que desaparecem', () => {
  const stored = [
    { id: '1', identity_key: 'ref:a', booking_date: '2026-11-20' },
    { id: '2', identity_key: 'ref:b', booking_date: '2026-11-21' },
    { id: '3', identity_key: 'ref:c', booking_date: '2026-11-01' },
  ]
  it('apaga só os pendentes da janela que o banco deixou de enviar', () => {
    expect(vanishedPending(stored, new Set(['ref:a']), '2026-11-13')).toEqual(['2'])
  })
  it('na recolha completa (sem data) considera todos', () => {
    expect(vanishedPending(stored, new Set(['ref:a']), null)).toEqual(['2', '3'])
  })
})
