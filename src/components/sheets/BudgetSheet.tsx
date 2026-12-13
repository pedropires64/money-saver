'use client'
import { useState } from 'react'
import { Check } from 'lucide-react'
import { Transaction, BudgetMap, Currency, RateInfo } from '@/lib/types'
import { CURRENCY_SYMBOL } from '@/lib/constants'
import Budget from '@/components/tabs/Budget'
import BottomSheet from '@/components/BottomSheet'
import AmountInput from '@/components/AmountInput'
import { formatAmountInput, parseAmount } from '@/lib/money'

interface Props {
  txns: Transaction[]
  bud: BudgetMap
  onUpdateBud: (cat: string, val: number) => void
  budgetCurrency: Currency
  rateInfo: RateInfo
  overallBudget: number | null
  onSetOverallBudget: (v: number | null) => void
  onClose: () => void
}

export default function BudgetSheet({ txns, bud, onUpdateBud, budgetCurrency, rateInfo, overallBudget, onSetOverallBudget, onClose }: Props) {
  const [value, setValue] = useState(overallBudget != null ? formatAmountInput(overallBudget) : '')
  const [saved, setSaved] = useState(false)

  function handleSave() {
    const v = parseAmount(value)
    onSetOverallBudget(v === null || v <= 0 ? null : v)
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  return (
    <BottomSheet title="Orçamento mensal" wide onClose={onClose}>
      <p className="sheet-intro">
        Define um limite de gasto mensal total. É independente dos orçamentos por categoria, que continuam abaixo.
      </p>
      <div className="mamt-wrap bud-total">
        <AmountInput
          value={value}
          onChange={setValue}
          placeholder="0"
          className="mamt"
        />
        <span className="mamt-cur">{CURRENCY_SYMBOL[budgetCurrency]}</span>
      </div>
      <button className="msave" onClick={handleSave}>{saved ? <>Guardado <Check size={16} className="inline-icon" aria-hidden="true" /></> : 'Guardar'}</button>

      <Budget txns={txns} bud={bud} onUpdateBud={onUpdateBud} budgetCurrency={budgetCurrency} rateInfo={rateInfo} />
    </BottomSheet>
  )
}
