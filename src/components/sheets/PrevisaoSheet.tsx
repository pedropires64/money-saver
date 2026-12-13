'use client'
import { useEffect, useRef } from 'react'
import { Chart, registerables } from 'chart.js'
import { Transaction, Currency, RateInfo } from '@/lib/types'
import { computeMonthForecast } from '@/lib/forecast'
import { fmtMoney } from '@/lib/currency'
import { getCssVar, withAlpha } from '@/lib/theme'
import Money from '@/components/Money'
import BottomSheet from '@/components/BottomSheet'

Chart.register(...registerables)

interface Props {
  txns: Transaction[]
  curY: number
  curM: number
  displayCurrency: Currency
  rateInfo: RateInfo
  onClose: () => void
}

export default function PrevisaoSheet({ txns, curY, curM, displayCurrency, rateInfo, onClose }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const chartRef = useRef<Chart | null>(null)
  const f = computeMonthForecast(txns, curY, curM, displayCurrency, rateInfo)

  useEffect(() => {
    if (!ref.current) return
    const tc = getCssVar('--ds-label', 'gray')
    const gc = getCssVar('--ds-border', 'transparent')
    const accentColor = getCssVar('--ds-accent', 'gray')
    const dashColor = getCssVar('--ds-text-2', 'gray')

    const rate = f.daysElapsed > 0 ? f.spentSoFar / f.daysElapsed : 0
    const labels = Array.from({ length: f.daysTotal }, (_, i) => String(i + 1))
    const gasto = Array.from({ length: f.daysTotal }, (_, i) => (i < f.daysElapsed ? f.series[i] : null))
    const previsao = Array.from({ length: f.daysTotal }, (_, i) => rate * (i + 1))

    if (chartRef.current) chartRef.current.destroy()
    chartRef.current = new Chart(ref.current, {
      type: 'line',
      data: {
        labels,
        datasets: [
          { label: 'Previsão', data: previsao, borderColor: dashColor, borderDash: [4, 4], borderWidth: 1.5, pointRadius: 0, fill: false },
          { label: 'Gasto', data: gasto, borderColor: accentColor, backgroundColor: withAlpha(accentColor, 0.15), fill: true, tension: 0.3, pointRadius: 0, borderWidth: 2 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmtMoney((ctx.raw as number) ?? 0, displayCurrency)}` } },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: tc, font: { size: 9 }, maxTicksLimit: 6 } },
          y: { grid: { color: gc }, border: { display: false }, ticks: { color: tc, font: { size: 9 } } },
        },
      },
    })
    return () => { chartRef.current?.destroy() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txns, curY, curM, displayCurrency, rateInfo.rate])

  return (
    <BottomSheet title="Previsão do mês" onClose={onClose}>
      <div className="prev-hero">
        <div className="prev-hero-val"><Money amount={f.forecast} currency={displayCurrency} compact /></div>
        <div className="prev-hero-meta">{f.daysElapsed} de {f.daysTotal} dias</div>
      </div>
      <p className="sheet-intro">
        Se continuares a gastar ao mesmo ritmo, é isto que o mês inteiro vai parecer.
      </p>
      <div className="prev-chart"><canvas ref={ref} /></div>
      <div className="prev-stats">
        <div className="prev-stat">
          <div className="cl">Gasto até agora</div>
          <div className="cv"><Money amount={f.spentSoFar} currency={displayCurrency} compact /></div>
        </div>
        <div className="prev-stat">
          <div className="cl">Média diária</div>
          <div className="cv"><Money amount={f.dailyAvg} currency={displayCurrency} compact /></div>
        </div>
      </div>
    </BottomSheet>
  )
}
