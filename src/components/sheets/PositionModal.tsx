'use client'
import { useState } from 'react'
import { Account, Currency, Position, PositionType, QuoteCurrency } from '@/lib/types'
import { POSITION_TYPE_OPTIONS } from '@/lib/positions'
import BottomSheet from '@/components/BottomSheet'
import AmountInput from '@/components/AmountInput'
import { DECIMALS, parseAmount } from '@/lib/money'

interface Props {
  accs: Account[]
  // Pré-selecionada quando aberto a partir do detalhe de uma conta de
  // investimento ("Nova posição dentro desta conta") — nesse caso o seletor
  // de conta fica escondido. Vazio quando aberto a partir da página
  // Investimentos ("Novo investimento") — aqui o utilizador escolhe a conta.
  accountId: string | null
  onClose: () => void
  onSave: (p: Omit<Position, 'id'>) => void
}

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function PositionModal({ accs, accountId, onClose, onSave }: Props) {
  const investAccs = accs.filter(a => a.type === 'invest')
  const presetAccount = accountId ? investAccs.find(a => a.id === accountId) ?? null : null

  const [selectedAccountId, setSelectedAccountId] = useState(accountId ?? investAccs[0]?.id ?? '')
  const [name, setName] = useState('')
  const [type, setType] = useState<PositionType>('etf')
  const [ticker, setTicker] = useState('')
  const [marketSymbol, setMarketSymbol] = useState('')
  const [quoteCurrency, setQuoteCurrency] = useState<QuoteCurrency | ''>('')
  const [currency, setCurrency] = useState<Currency>(presetAccount?.currency ?? 'EUR')
  const [units, setUnits] = useState('')
  const [currentValue, setCurrentValue] = useState('')
  const [error, setError] = useState('')

  const targetAccount = investAccs.find(a => a.id === selectedAccountId) ?? null

  function handleSave() {
    const n = name.trim()
    if (!n) { setError('Indica um nome'); return }
    if (!targetAccount) { setError('Escolhe uma conta de investimento'); return }
    onSave({
      accountId: targetAccount.id,
      name: n,
      type,
      ticker: ticker.trim() || null,
      marketSymbol: marketSymbol.trim() || null,
      quoteCurrency: quoteCurrency || null,
      currency,
      units: parseAmount(units),
      currentValue: parseAmount(currentValue) ?? 0,
      valueSource: 'manual',
      lastUpdated: todayStr(),
    })
  }

  if (investAccs.length === 0) {
    return (
      <BottomSheet title="Nova posição" onClose={onClose}>
        <p style={{ fontSize: 13, color: 'var(--ds-text-2)', lineHeight: 1.6 }}>
          Ainda não tens nenhuma conta de investimento. Cria uma primeiro em Património.
        </p>
      </BottomSheet>
    )
  }

  return (
    <BottomSheet title="Nova posição" onClose={onClose}>
      <div className="acc-add-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
        {!presetAccount && (
          <div style={{ gridColumn: '1 / -1' }}>
            <label>Conta</label>
            <select value={selectedAccountId} onChange={e => { setSelectedAccountId(e.target.value); setCurrency(investAccs.find(a => a.id === e.target.value)?.currency ?? 'EUR') }}>
              {investAccs.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
        )}
        <div style={{ gridColumn: '1 / -1' }}>
          <label>Nome</label>
          <input type="text" autoFocus value={name} onChange={e => { setName(e.target.value); setError('') }} />
        </div>
        <div>
          <label>Tipo</label>
          <select value={type} onChange={e => setType(e.target.value as PositionType)}>
            {POSITION_TYPE_OPTIONS.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label>Ticker (opcional)</label>
          <input type="text" value={ticker} onChange={e => setTicker(e.target.value.toUpperCase())} />
        </div>
        <div>
          <label>Símbolo de mercado (opcional)</label>
          <input type="text" placeholder="ex. BTC-USD.CC" value={marketSymbol} onChange={e => setMarketSymbol(e.target.value)} />
        </div>
        <div>
          <label>Moeda de cotação (opcional)</label>
          <select value={quoteCurrency} onChange={e => setQuoteCurrency(e.target.value as QuoteCurrency | '')}>
            <option value="">—</option>
            <option value="EUR">EUR</option>
            <option value="CHF">CHF</option>
            <option value="USD">USD</option>
          </select>
        </div>
        <div>
          <label>Moeda do valor</label>
          <select value={currency} onChange={e => setCurrency(e.target.value as Currency)}>
            <option value="EUR">EUR</option>
            <option value="CHF">CHF</option>
          </select>
        </div>
        <div>
          <label>Unidades (opcional)</label>
          <AmountInput decimals={DECIMALS.units} value={units} onChange={setUnits} />
        </div>
        <div>
          <label>Valor atual</label>
          <AmountInput placeholder="0,00" value={currentValue} onChange={setCurrentValue} />
        </div>
        {error && <div className="acc-err" style={{ gridColumn: '1 / -1' }}>{error}</div>}
      </div>
      <button className="msave" style={{ marginTop: 14 }} onClick={handleSave}>Guardar</button>
    </BottomSheet>
  )
}
