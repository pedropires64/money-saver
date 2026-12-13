'use client'
import { useEffect, useRef, useState } from 'react'
import { Chart, registerables, type ScriptableContext } from 'chart.js'
import { Currency } from '@/lib/types'
import { formatAmount } from '@/lib/format'
import { EmptyState } from './States'

Chart.register(...registerables)

// Gráfico de linha com área em gradiente (Chart.js, a biblioteca da app).
// O canvas não entende variáveis CSS nem light-dark(): as cores são lidas já
// resolvidas em elementos "sonda" dentro do próprio gráfico, por isso seguem
// o destaque e o modo claro/escuro de onde o gráfico está. colorKey força
// nova leitura quando o destaque ou o tema mudam sem o sistema mudar.
// 0 pontos → estado vazio; 1 ponto → linha plana com o ponto marcado.

export interface ChartPoint { date: string; value: number }

interface Props {
  points: ChartPoint[]
  currency: Currency
  label: string
  height?: number
  colorKey?: string
}

function withAlpha(rgb: string, alpha: number): string {
  const m = rgb.match(/[\d.]+/g)
  if (!m || m.length < 3) return rgb
  return `rgba(${m[0]}, ${m[1]}, ${m[2]}, ${alpha})`
}

function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function AreaChart({ points, currency, label, height = 180, colorKey }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const accentProbe = useRef<HTMLSpanElement>(null)
  const labelProbe = useRef<HTMLSpanElement>(null)
  const surfaceProbe = useRef<HTMLSpanElement>(null)
  const empty = points.length === 0
  // muda quando o sistema passa de claro para escuro (ou vice-versa)
  const [scheme, setScheme] = useState(0)
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setScheme(n => n + 1)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    if (empty || !canvasRef.current || !accentProbe.current || !labelProbe.current || !surfaceProbe.current) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const accent = getComputedStyle(accentProbe.current).color
    const muted = getComputedStyle(labelProbe.current).color
    const surface = getComputedStyle(surfaceProbe.current).color
    const single = points.length === 1
    const series = single ? [points[0], points[0]] : points

    const chart = new Chart(canvasRef.current, {
      type: 'line',
      data: {
        labels: series.map(p => p.date),
        datasets: [{
          data: series.map(p => p.value),
          borderColor: accent,
          borderWidth: 1.75,
          tension: 0.35,
          fill: true,
          pointRadius: single ? [0, 3] : 0,
          pointBackgroundColor: accent,
          pointHoverRadius: 4,
          pointHoverBackgroundColor: accent,
          pointHoverBorderColor: surface,
          pointHoverBorderWidth: 2,
          backgroundColor: (ctx: ScriptableContext<'line'>) => {
            const { chart: c } = ctx
            const area = c.chartArea
            if (!area) return 'transparent'
            const g = c.ctx.createLinearGradient(0, area.top, 0, area.bottom)
            g.addColorStop(0, withAlpha(accent, 0.3))
            g.addColorStop(1, withAlpha(accent, 0))
            return g
          },
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: reduced ? false : { duration: 500, easing: 'easeOutCubic' },
        interaction: { mode: 'index', intersect: false },
        layout: { padding: { top: 6, bottom: 2 } },
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: !single,
            displayColors: false,
            backgroundColor: surface,
            titleColor: muted,
            bodyColor: accent,
            borderColor: withAlpha(muted, 0.3),
            borderWidth: 1,
            padding: 10,
            callbacks: {
              title: items => dayLabel(String(items[0].label)),
              label: item => formatAmount(item.parsed.y ?? 0, currency),
            },
          },
        },
        scales: { x: { display: false }, y: { display: false, grace: '8%' } },
      },
    })
    return () => chart.destroy()
  }, [points, currency, empty, colorKey, scheme])

  if (empty) return <EmptyState title="Sem dados neste período" text="O gráfico aparece quando houver valores registados." />

  return (
    <div className="ds-chart" style={{ height }}>
      <span ref={accentProbe} className="ds-chart-probe" style={{ color: 'var(--ds-accent)' }} />
      <span ref={labelProbe} className="ds-chart-probe" style={{ color: 'var(--ds-label)' }} />
      <span ref={surfaceProbe} className="ds-chart-probe" style={{ color: 'var(--ds-surface-2)' }} />
      <canvas ref={canvasRef} role="img" aria-label={label} />
    </div>
  )
}
