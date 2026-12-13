'use client'
import { useState } from 'react'
import { Account, Currency, Position, RateInfo, Transaction } from '@/lib/types'
import { TriangleAlert } from 'lucide-react'
import { computeAccountLiquidity } from '@/lib/balance'
import { convert, round2 } from '@/lib/currency'
import { sortAccountsForPicker } from '@/lib/accounts'
import BottomSheet from '@/components/BottomSheet'
import AmountInput from '@/components/AmountInput'
import { formatAmountInput, parseAmount } from '@/lib/money'

export interface InvestPayload {
  originAccountId: string
  amt: number
  currency: Currency
  toAmt: number
  date: string
}

interface Props {
  position: Position
  accs: Account[]
  allTxns: Transaction[]
  positions: Position[]
  rateInfo: RateInfo
  onClose: () => void
  onSave: (payload: InvestPayload) => void
}

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// "Investir" — transferência de uma conta bancária/dinheiro, ou da liquidez
// da própria conta de investimento, para esta posição.
// Aumenta sempre o valor atual da posição (nunca pode aparecer como perda,
// ver src/lib/contextualAdd.ts e o handler em ExpenseTracker.tsx).
export default function InvestModal({ position, accs, allTxns, positions, rateInfo, onClose, onSave }: Props) {
  const ownAccount = accs.find(a => a.id === position.accountId) ?? null
  const originList = [
    ...sortAccountsForPicker(accs.filter(a => a.type !== 'invest'), position.currency),
    ...(ownAccount ? [ownAccount] : []),
  ]
  const [originAccountId, setOriginAccountId] = useState(originList[0]?.id ?? '')
  const [amt, setAmt] = useState('')
  const [currency, setCurrency] = useState<Currency>(position.currency)
  const [convertedAmt, setConvertedAmt] = useState('')
  const [date, setDate] = useState(todayStr())
  const [error, setError] = useState('')

  const originAccount = accs.find(a => a.id === originAccountId) ?? null
  const crossCurrency = !!(originAccount && originAccount.currency !== position.currency)
  const fromOwnLiquidity = !!originAccount && originAccount.id === position.accountId
  // Só avisa, nunca bloqueia (como no registo rápido).
  const liquidityAfter = fromOwnLiquidity
    ? computeAccountLiquidity(originAccount!, allTxns, positions) - Math.abs(parseAmount(amt) ?? 0)
    : null

  function handleAmtChange(v: string) {
    setAmt(v)
    setError('')
    const a = Math.abs(parseAmount(v) ?? 0)
    if (crossCurrency) setConvertedAmt(formatAmountInput(round2(convert(a, currency, position.currency, rateInfo.rate))))
  }

  function handleOriginChange(id: string) {
    setOriginAccountId(id)
    const acc = accs.find(a => a.id === id)
    if (acc) setCurrency(acc.currency)
    const a = Math.abs(parseAmount(amt) ?? 0)
    if (acc && acc.currency !== position.currency) setConvertedAmt(formatAmountInput(round2(convert(a, acc.currency, position.currency, rateInfo.rate))))
    else setConvertedAmt('')
  }

  function handleSave() {
    const a = Math.abs(parseAmount(amt) ?? 0)
    if (a === 0) { setError('Indica um valor válido'); return }
    if (!originAccount) { setError('Escolhe uma conta de origem'); return }
    const toAmt = crossCurrency ? (parseAmount(convertedAmt) || a) : a
    onSave({ originAccountId: originAccount.id, amt: a, currency, toAmt, date })
  }

  return (
    <BottomSheet title={`Investir — ${position.name}`} onClose={onClose}>
      <div className="acc-add-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>De que conta</label>
          <select value={originAccountId} onChange={e => handleOriginChange(e.target.value)}>
            {originList.map(a => (
              <option key={a.id} value={a.id}>
                {a.id === position.accountId ? `Liquidez de ${a.name}` : a.name} ({a.currency})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label>Valor</label>
          <AmountInput autoFocus placeholder="0,00" value={amt} onChange={handleAmtChange} />
        </div>
        <div>
          <label>Data</label>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} />
        </div>
        {crossCurrency && (
          <div style={{ gridColumn: '1 / -1' }}>
            <label>≈ será recebido na posição ({position.currency}) — editável</label>
            <AmountInput value={convertedAmt} onChange={setConvertedAmt} />
          </div>
        )}
        {liquidityAfter !== null && liquidityAfter < 0 && (
          <div className="neg-warn" style={{ gridColumn: '1 / -1' }}><TriangleAlert size={16} /> A liquidez desta conta fica negativa</div>
        )}
        {error && <div className="acc-err" style={{ gridColumn: '1 / -1' }}>{error}</div>}
      </div>
      <button className="msave" onClick={handleSave}>Investir</button>
    </BottomSheet>
  )
}
