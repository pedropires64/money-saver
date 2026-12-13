'use client'
import { useState } from 'react'
import { ChevronLeft, RefreshCw, TrendingUp, Trash2 } from 'lucide-react'
import { Account, Currency, Position, PositionType, PositionValueRecord, QuoteCurrency, RateInfo, Transaction } from '@/lib/types'
import { POSITION_TYPE_OPTIONS, computeGain, computeInvestedAmount } from '@/lib/positions'
import { fetchMarketData } from '@/lib/marketData'
import { getUsdRate } from '@/lib/rates'
import { convert, round2, toDMY } from '@/lib/currency'
import Money from '@/components/Money'
import AmountInput from '@/components/AmountInput'
import { formatAmountInput, parseAmount } from '@/lib/money'
import Amount from '@/components/ui/Amount'
import AreaChart from '@/components/ui/AreaChart'
import DeltaChip from '@/components/ui/DeltaChip'
import { EmptyState } from '@/components/ui/States'

interface Props {
  position: Position
  account: Account
  allTxns: Transaction[]
  history: PositionValueRecord[]
  rateInfo: RateInfo
  onBack: () => void
  onInvest: () => void
  onUpdateValue: (id: string, newValue: number, source?: 'manual' | 'market') => void
  onEditPosition: (id: string, patch: Partial<Omit<Position, 'id'>>) => void
  onDeletePosition: (id: string) => void
}

// Ecrã de detalhe de posição — nome, valor, investido, ganho/perda,
// histórico de valor, "Investir" e apagar.
export default function PosicaoDetalhe({
  position, account, allTxns, history, rateInfo, onBack, onInvest, onUpdateValue, onEditPosition, onDeletePosition,
}: Props) {
  const [updatingValue, setUpdatingValue] = useState(false)
  const [valueInput, setValueInput] = useState(formatAmountInput(position.currentValue))
  const [editingName, setEditingName] = useState(false)
  const [nameVal, setNameVal] = useState(position.name)
  const [tickerVal, setTickerVal] = useState(position.ticker || '')
  const [marketSymbolVal, setMarketSymbolVal] = useState(position.marketSymbol || '')
  const [marketUpdating, setMarketUpdating] = useState(false)
  const [marketError, setMarketError] = useState('')

  const invested = computeInvestedAmount(position.id, allTxns)
  const gain = computeGain(position, allTxns)
  const sortedHistory = [...history].sort((a, b) => b.date.localeCompare(a.date))

  function startUpdateValue() {
    setValueInput(formatAmountInput(position.currentValue))
    setUpdatingValue(true)
  }

  function commitValue() {
    setUpdatingValue(false)
    const v = parseAmount(valueInput)
    if (v === null || v === position.currentValue) return
    onUpdateValue(position.id, v, 'manual')
  }

  function commitName() {
    setEditingName(false)
    const name = nameVal.trim()
    if (!name || name === position.name) { setNameVal(position.name); return }
    onEditPosition(position.id, { name })
  }

  function commitTicker() {
    const t = tickerVal.trim().toUpperCase() || null
    if (t === (position.ticker || null)) return
    onEditPosition(position.id, { ticker: t })
  }

  function commitMarketSymbol() {
    const s = marketSymbolVal.trim() || null
    if (s === (position.marketSymbol || null)) return
    onEditPosition(position.id, { marketSymbol: s })
  }

  // "Atualizar com o mercado": preço × unidades, convertido da moeda de
  // cotação (quoteCurrency — pode ser USD) para a moeda da posição. USD usa a
  // taxa Frankfurter própria (ver getUsdRate); EUR/CHF usa a taxa já em uso
  // no resto da app (rateInfo).
  async function handleMarketUpdate() {
    if (!position.marketSymbol || !position.units) return
    setMarketUpdating(true)
    setMarketError('')
    try {
      const result = await fetchMarketData([position.marketSymbol])
      const quote = result.data[position.marketSymbol]
      if (!quote) { setMarketError('Sem dados de mercado para este símbolo.'); return }
      const quoteCur: QuoteCurrency = position.quoteCurrency ?? position.currency
      const raw = quote.price * position.units
      const newValue = quoteCur === position.currency
        ? raw
        : quoteCur === 'USD'
          ? raw * await getUsdRate(position.currency)
          : convert(raw, quoteCur, position.currency, rateInfo.rate)
      onUpdateValue(position.id, round2(newValue), 'market')
    } finally {
      setMarketUpdating(false)
    }
  }

  function handleDelete() {
    if (confirm(`Eliminar ${position.name}?`)) { onDeletePosition(position.id); onBack() }
  }

  // Gráfico do histórico real (do mais antigo para o mais recente).
  const chartPoints = [...sortedHistory].reverse().map(h => ({ date: h.date, value: h.value }))

  return (
    <div className="ds-scope pos-screen">
      <div className="screen-top">
        <button className="screen-back" onClick={onBack} aria-label="voltar"><ChevronLeft size={20} /></button>
        <h1 className="screen-title">{position.name}</h1>
      </div>

      <section className="ds-hero ds-glow ds-glow--bleed" aria-label="Valor atual">
        <div className="ds-label">Valor atual · {account.name}</div>
        {updatingValue ? (
          <AmountInput
            className="mamt pos-value-input" autoFocus value={valueInput}
            onChange={setValueInput}
            onBlur={commitValue}
            onKeyDown={e => { if (e.key === 'Enter') commitValue(); if (e.key === 'Escape') setUpdatingValue(false) }}
          />
        ) : (
          <button type="button" className="ds-hero-amount" onClick={startUpdateValue} aria-label="Atualizar o valor atual">
            <Amount value={position.currentValue} currency={position.currency} size="xl" />
          </button>
        )}
        <div className="ds-hero-meta">
          <DeltaChip ratio={gain.pct !== null ? gain.pct / 100 : null} label="desde o investimento" />
          <span className="ds-label">desde o investimento</span>
        </div>
        {chartPoints.length >= 2 && (
          <div className="ds-hero-chart">
            <AreaChart points={chartPoints} currency={position.currency} label={`Evolução do valor de ${position.name}`} height={150} />
          </div>
        )}
      </section>

      <div className="pos-stats">
        <div className="ds-card">
          <div className="ds-label">Investido</div>
          <Amount value={invested} currency={position.currency} size="l" />
        </div>
        <div className="ds-card">
          <div className="ds-label">Ganho/Perda</div>
          <Amount value={gain.amount} currency={position.currency} size="l" sign="always" tone="auto" />
        </div>
      </div>

      <div className="slbl">Detalhes</div>
      <div className="ds-card pos-form">
        <div className="pos-field">
          <label className="ds-label" htmlFor="pos-name">Nome</label>
          {editingName ? (
            <input
              id="pos-name" className="ani" type="text" autoFocus value={nameVal}
              onChange={e => setNameVal(e.target.value)}
              onBlur={commitName}
              onKeyDown={e => { if (e.key === 'Enter') commitName(); if (e.key === 'Escape') { setEditingName(false); setNameVal(position.name) } }}
            />
          ) : (
            <button id="pos-name" type="button" className="pos-name-btn" onClick={() => setEditingName(true)}>{position.name}</button>
          )}
        </div>

        <div className="pos-field-row">
          <div className="pos-field">
            <label className="ds-label" htmlFor="pos-type">Tipo</label>
            <select id="pos-type" className="atype" value={position.type} onChange={e => onEditPosition(position.id, { type: e.target.value as PositionType })}>
              {POSITION_TYPE_OPTIONS.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}
            </select>
          </div>
          <div className="pos-field">
            <label className="ds-label" htmlFor="pos-cur">Moeda</label>
            <select id="pos-cur" className="acur" value={position.currency} onChange={e => onEditPosition(position.id, { currency: e.target.value as Currency })}>
              <option value="EUR">EUR</option>
              <option value="CHF">CHF</option>
            </select>
          </div>
        </div>

        <div className="pos-field-row">
          <div className="pos-field">
            <label className="ds-label" htmlFor="pos-ticker">Ticker (opcional)</label>
            <input
              id="pos-ticker" className="ani" type="text" value={tickerVal} placeholder="—"
              onChange={e => setTickerVal(e.target.value)}
              onBlur={commitTicker}
              onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
            />
          </div>
          <div className="pos-field">
            <label className="ds-label" htmlFor="pos-quote">Moeda de cotação</label>
            <select
              id="pos-quote" className="acur" value={position.quoteCurrency ?? ''}
              onChange={e => onEditPosition(position.id, { quoteCurrency: (e.target.value || null) as QuoteCurrency | null })}
            >
              <option value="">—</option>
              <option value="EUR">EUR</option>
              <option value="CHF">CHF</option>
              <option value="USD">USD</option>
            </select>
          </div>
        </div>

        <div className="pos-field">
          <label className="ds-label" htmlFor="pos-symbol">Símbolo de mercado (opcional)</label>
          <input
            id="pos-symbol" className="ani" type="text" value={marketSymbolVal} placeholder="ex. 0SWE.XETRA, BTC-USD.CC"
            onChange={e => setMarketSymbolVal(e.target.value)}
            onBlur={commitMarketSymbol}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          />
        </div>
      </div>

      <div className="slbl">Histórico de valor</div>
      {sortedHistory.length === 0 ? (
        <div className="ds-card"><EmptyState title="Sem histórico" text="Cada atualização do valor fica registada aqui." /></div>
      ) : (
        <div className="catlist">
          {sortedHistory.map(h => (
            <div className="catlist-row" key={h.id}>
              <span className="catlist-name">{toDMY(h.date)}</span>
              <span className="catlist-val"><Money amount={h.value} currency={position.currency} /></span>
            </div>
          ))}
        </div>
      )}

      <div className="pos-actions">
        <button type="button" className="ds-btn ds-btn--primary ds-btn--block" onClick={onInvest}>
          <TrendingUp size={20} aria-hidden="true" /> Investir
        </button>
        {position.marketSymbol && position.units ? (
          <>
            <button type="button" className="ds-btn ds-btn--secondary ds-btn--block" onClick={handleMarketUpdate} disabled={marketUpdating}>
              <RefreshCw size={20} aria-hidden="true" className={marketUpdating ? 'bank-spin' : undefined} />
              {marketUpdating ? 'A atualizar…' : 'Atualizar com o mercado'}
            </button>
            {marketError && <div className="acc-err" role="alert">{marketError}</div>}
          </>
        ) : null}
        <button type="button" className="ds-btn ds-btn--block pos-delete" onClick={handleDelete}>
          <Trash2 size={20} aria-hidden="true" /> Apagar posição
        </button>
      </div>
    </div>
  )
}
