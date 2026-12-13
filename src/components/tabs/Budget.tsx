'use client'
import { useEffect, useRef, useState } from 'react'
import { Chart, registerables } from 'chart.js'
import { Transaction, BudgetMap, Currency, RateInfo } from '@/lib/types'
import { EXP, CURRENCY_SYMBOL, catLabel } from '@/lib/constants'
import { convert, fmtMoney } from '@/lib/currency'
import { getCssVar, withAlpha } from '@/lib/theme'
import { isCountedTxn } from '@/lib/balance'
import { formatAmountInput, parseAmount } from '@/lib/money'
import AmountInput from '@/components/AmountInput'

Chart.register(...registerables)

// Orçamento de uma categoria: grava ao sair do campo (como antes).
function BudgetField({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState(formatAmountInput(value))
  return (
    <AmountInput className="bi" value={text} onChange={setText}
      onBlur={() => {
        const v = Math.max(0, parseAmount(text) ?? 0)
        setText(formatAmountInput(v))
        if (v !== value) onCommit(v)
      }} />
  )
}

// Padrão às riscas para as barras "excedido" — para quem não distingue bem
// verde/vermelho, a diferença não depende só da cor (WCAG: não usar só cor).
function stripePattern(color: string, stripe: string): CanvasPattern | string {
  if (typeof document === 'undefined') return color
  const c = document.createElement('canvas')
  c.width = 8
  c.height = 8
  const ctx = c.getContext('2d')
  if (!ctx) return color
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 8, 8)
  ctx.strokeStyle = stripe
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, 8)
  ctx.lineTo(8, 0)
  ctx.stroke()
  return ctx.createPattern(c, 'repeat') || color
}

interface Props {
  txns: Transaction[]
  bud: BudgetMap
  onUpdateBud: (cat: string, val: number) => void
  budgetCurrency: Currency
  rateInfo: RateInfo
}

export default function Budget({ txns, bud, onUpdateBud, budgetCurrency, rateInfo }: Props) {
  const budRef = useRef<HTMLCanvasElement>(null)
  const budChart = useRef<Chart | null>(null)

  useEffect(() => {
    if (!budRef.current) return
    const tc = getCssVar('--ds-label', 'gray')
    const gc = getCssVar('--ds-border', 'transparent')
    const sym = budgetCurrency === 'EUR' ? '€' : 'CHF '
    const positiveColor = getCssVar('--ds-pos', 'gray')
    const dangerColor = getCssVar('--ds-neg', 'gray')
    const stripeColor = withAlpha(getCssVar('--ds-surface-1', 'white'), 0.55)

    // "real" por categoria: cada transação convertida para a moeda do orçamento antes de somar
    const actual: Record<string, number> = {}
    txns.filter(t => isCountedTxn(t) && t.amt < 0).forEach(t => {
      actual[t.cat] = (actual[t.cat] || 0) + Math.abs(convert(t.amt, t.currency, budgetCurrency, rateInfo.rate))
    })

    if (budChart.current) budChart.current.destroy()
    budChart.current = new Chart(budRef.current, {
      type: 'bar',
      data: {
        labels: EXP.map(catLabel),
        datasets: [
          { label: 'Orçamento', data: EXP.map(k => bud[k] || 0), backgroundColor: withAlpha(positiveColor, 0.2), borderRadius: 3, borderSkipped: false as const },
          { label: 'Real', data: EXP.map(k => actual[k] || 0), backgroundColor: EXP.map(k => (actual[k] || 0) > (bud[k] || 0) ? stripePattern(dangerColor, stripeColor) : positiveColor), borderRadius: 3, borderSkipped: false as const },
        ],
      },
      options: {
        indexAxis: 'y' as const,
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmtMoney(ctx.raw as number, budgetCurrency)}` } } },
        scales: {
          x: { grid: { color: gc }, border: { display: false }, ticks: { color: tc, font: { size: 10 }, callback: v => sym + v } },
          y: { grid: { display: false }, ticks: { color: tc, font: { size: 11 } } },
        },
      },
    })
    return () => budChart.current?.destroy()
  }, [txns, bud, budgetCurrency, rateInfo])

  return (
    <>
      <div className="slbl">Orçamento mensal por categoria ({budgetCurrency})</div>
      <div className="bud-grid">
        {EXP.map(k => (
          <div key={k} className="bf">
            <label className="bl">{catLabel(k)}</label>
            <BudgetField value={bud[k] || 0} onCommit={v => onUpdateBud(k, v)} />
          </div>
        ))}
      </div>
      <div className="card bud-chart">
        <div className="cl">Orçamento vs. real ({CURRENCY_SYMBOL[budgetCurrency]})</div>
        <div style={{ position: 'relative', height: EXP.length * 44 + 60 }}><canvas ref={budRef} /></div>
        <div className="leg">
          <span><i className="leg-budget" />Orçamento</span>
          <span><i className="leg-real" />Real (dentro)</span>
          <span><i className="leg-over" />Real (excedido)</span>
        </div>
      </div>
    </>
  )
}
