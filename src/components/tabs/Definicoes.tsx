'use client'
import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { AppSettings, RateInfo, Currency } from '@/lib/types'
import { toDMY } from '@/lib/currency'
import { DECIMALS, formatAmountInput, parseAmount } from '@/lib/money'
import AmountInput from '@/components/AmountInput'
import PillSelector from '@/components/ui/PillSelector'

const CURRENCY_OPTS = [
  { value: 'EUR', label: '€', aria: 'Euro' },
  { value: 'CHF', label: 'CHF', aria: 'Franco suíço' },
] as const

interface Props {
  settings: AppSettings
  rateInfo: RateInfo
  onSetDisplayCurrency: (c: Currency) => void
  onSetBudgetCurrency: (c: Currency) => void
  onSetManualRate: (rate: number | null) => void
}

export default function Definicoes({ settings, rateInfo, onSetDisplayCurrency, onSetBudgetCurrency, onSetManualRate }: Props) {
  const [manualInput, setManualInput] = useState(formatAmountInput(settings.manualRate ?? rateInfo.rate, DECIMALS.fx))
  const useManual = settings.manualRate != null

  function applyManual() {
    const v = parseAmount(manualInput)
    onSetManualRate(v === null || v <= 0 ? null : v)
  }

  return (
    <div className="set-groups">
      <div className="slbl">Moeda</div>
      <div className="set-card">
        <div className="set-row">
          <span className="set-row-label">Mostrar valores em</span>
          <PillSelector label="Moeda de visualização" value={settings.displayCurrency} onChange={onSetDisplayCurrency} options={CURRENCY_OPTS} />
        </div>
      </div>

      <div className="slbl">Câmbio EUR / CHF</div>
      <div className="set-card">
        <div className="set-row set-row--stack">
          <div className="set-row-main">
            <span className="set-row-label">Taxa atual</span>
            <span className="set-row-meta">
              {rateInfo.source === 'manual' && 'Fixada manualmente'}
              {rateInfo.source === 'fallback' && <><TriangleAlert size={16} className="inline-icon set-warn" aria-hidden="true" /> Estimativa, sem ligação</>}
              {(rateInfo.source === 'fresh' || rateInfo.source === 'cached') && `Atualizado em ${toDMY(rateInfo.date)} (frankfurter.dev)`}
            </span>
          </div>
          <span className="set-rate">1 EUR = {rateInfo.rate.toFixed(4).replace('.', ',')} CHF</span>
        </div>
        <label className="set-row set-switch-row">
          <span className="set-row-label">Fixar taxa manual</span>
          <input
            type="checkbox"
            role="switch"
            className="ds-switch"
            checked={useManual}
            onChange={e => {
              if (e.target.checked) {
                applyManual()
              } else {
                onSetManualRate(null)
              }
            }}
          />
        </label>
        {useManual && (
          <label className="set-row set-row--field">
            <span className="set-row-label">1 EUR = X CHF</span>
            <AmountInput
              className="bi set-input"
              decimals={DECIMALS.fx}
              value={manualInput}
              onChange={setManualInput}
              onBlur={applyManual}
            />
          </label>
        )}
      </div>

      <div className="slbl">Orçamento</div>
      {/* O cartão continua no DefinicoesSheet, com a ligação "Orçamento por categoria". */}
      <div className="set-card set-card--open-bottom">
        <label className="set-row">
          <span className="set-row-label">Moeda do orçamento</span>
          <select className="set-select" value={settings.budgetCurrency} onChange={e => onSetBudgetCurrency(e.target.value as Currency)}>
            <option value="EUR">EUR</option>
            <option value="CHF">CHF</option>
          </select>
        </label>
      </div>
    </div>
  )
}
