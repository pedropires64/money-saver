'use client'
import { useEffect, useRef, useState } from 'react'
import { Chart, registerables, ChartConfiguration } from 'chart.js'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { Transaction, Currency, RateInfo } from '@/lib/types'
import { MN, CC, catLabel } from '@/lib/constants'
import { resolveCssColor } from '@/lib/theme'
import { isCountedTxn } from '@/lib/balance'
import CategoryList from '@/components/CategoryList'
import { categoryRows } from '@/lib/categoryRows'
import { categoryTone } from '@/lib/palette'
import { capitalize } from '@/lib/text'
import Amount from '@/components/ui/Amount'
import UnderlineTabs from '@/components/ui/UnderlineTabs'
import PillSelector from '@/components/ui/PillSelector'
import { EmptyState } from '@/components/ui/States'

interface Props {
  allTxns: Transaction[]
  curY: number
  curM: number // 0-11, mês em navegação no ecrã principal — usado como fim do período
  displayCurrency: Currency
  rateInfo: RateInfo
  onBack: () => void
  addLabel: string
  onAdd: () => void
}

type Period = 1 | 3 | 6
type Kind = 'despesas' | 'receitas'
// Separador do resumo: Saídas e Entradas mostram o donut e a lista do tipo;
// Saldo mostra só a diferença (Entradas − Saídas).
type Tab = 'out' | 'in' | 'net'
const TABS = [{ value: 'out', label: 'Saídas' }, { value: 'in', label: 'Entradas' }, { value: 'net', label: 'Saldo' }] as const
const PERIOD_OPTS = [
  { value: '1', label: '1M', aria: 'um mês' },
  { value: '3', label: '3M', aria: 'três meses' },
  { value: '6', label: '6M', aria: 'seis meses' },
] as const

// Meses do carrossel: do primeiro mês com movimentos (no máximo 36 meses
// para trás, pelo menos 12) até ao mais recente entre hoje e o mês escolhido.
function carouselMonths(allTxns: Transaction[], selY: number, selM: number): Array<{ y: number; m: number }> {
  const now = new Date()
  let endY = now.getFullYear(), endM = now.getMonth()
  if (selY * 12 + selM > endY * 12 + endM) { endY = selY; endM = selM }
  let first = endY * 12 + endM - 11
  for (const t of allTxns) {
    const y = Number(t.date.slice(0, 4)), m = Number(t.date.slice(5, 7)) - 1
    if (y * 12 + m < first) first = y * 12 + m
  }
  first = Math.min(Math.max(first, endY * 12 + endM - 35), selY * 12 + selM)
  return monthsBack(endY, endM, endY * 12 + endM - first + 1)
}

function monthsBack(y: number, m: number, count: number): Array<{ y: number; m: number }> {
  const out: Array<{ y: number; m: number }> = []
  let yy = y, mm = m
  for (let i = 0; i < count; i++) {
    out.push({ y: yy, m: mm })
    mm--
    if (mm < 0) { mm = 11; yy-- }
  }
  return out.reverse()
}

function daysInMonth0(y: number, m0: number): number {
  return new Date(y, m0 + 1, 0).getDate()
}

function formatRange(months: Array<{ y: number; m: number }>): string {
  const start = months[0]
  const end = months[months.length - 1]
  const lastDay = daysInMonth0(end.y, end.m)
  const sameYear = start.y === end.y
  const startPart = `1 ${MN[start.m].slice(0, 3)}${sameYear ? '' : ` ${start.y}`}`
  const endPart = `${lastDay} ${MN[end.m].slice(0, 3)} ${end.y}`
  return `${startPart} – ${endPart}`
}

Chart.register(...registerables)

export default function Categorias({ allTxns, curY: propY, curM: propM, displayCurrency, rateInfo, onBack, addLabel, onAdd }: Props) {
  const [period, setPeriod] = useState<Period>(1)
  const [kind, setKind] = useState<Kind>('despesas')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const chartRef = useRef<Chart | null>(null)
  // Mês escolhido no carrossel (só nesta vista): começa no mês do ecrã
  // principal e volta a ele se esse mudar.
  const [sel, setSel] = useState({ y: propY, m: propM })
  const [seenProp, setSeenProp] = useState(`${propY}-${propM}`)
  if (seenProp !== `${propY}-${propM}`) { setSeenProp(`${propY}-${propM}`); setSel({ y: propY, m: propM }) }
  const curY = sel.y, curM = sel.m
  const [tab, setTab] = useState<Tab>('out')
  const carouselRef = useRef<HTMLDivElement>(null)

  const months = monthsBack(curY, curM, period)
  const monthKeys = new Set(months.map(x => `${x.y}-${x.m}`))
  const periodTxns = allTxns.filter(t => {
    if (!isCountedTxn(t)) return false
    const d = new Date(t.date + 'T00:00:00')
    return monthKeys.has(`${d.getFullYear()}-${d.getMonth()}`)
  })

  const out = categoryRows(periodTxns, 'despesas', displayCurrency, rateInfo.rate)
  const inc = categoryRows(periodTxns, 'receitas', displayCurrency, rateInfo.rate)
  const tOut = out.total
  const tIn = inc.total
  const tNet = tIn - tOut

  const { rows } = kind === 'despesas' ? out : inc
  // Centro do donut: a categoria maior do separador ativo (o total já está no cartão de cima).
  const topRow = rows.reduce<(typeof rows)[number] | null>((m, r) => (!m || r.v > m.v ? r : m), null)

  const range = formatRange(months)

  useEffect(() => {
    if (!canvasRef.current) return
    if (rows.length === 0) { chartRef.current?.destroy(); chartRef.current = null; return }
    const el = canvasRef.current
    const textColor = resolveCssColor(el, '--ds-label', 'gray')
    const borderColor = resolveCssColor(el, '--ds-surface-1', 'black')
    const toneColor = (k: string) => resolveCssColor(el, `--ds-tone-${categoryTone(k, CC[k])}`, 'gray')
    // A percentagem da categoria maior já está no centro: sem etiqueta fora do anel.
    const topIdx = rows.reduce((m, r, i) => (r.v > rows[m].v ? i : m), 0)

    const config: ChartConfiguration<'doughnut'> = {
      type: 'doughnut',
      data: {
        labels: rows.map(r => r.k),
        datasets: [{
          data: rows.map(r => r.v),
          backgroundColor: rows.map(r => toneColor(r.k)),
          borderColor,
          borderWidth: 2,
          borderRadius: 4,
          spacing: 0,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        cutout: '76%',
        layout: { padding: 22 },
        animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : undefined,
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
      },
      plugins: [{
        id: 'pctLabels',
        afterDraw(chart) {
          const meta = chart.getDatasetMeta(0)
          const ctx = chart.ctx
          meta.data.forEach((arc, i) => {
            const pct = rows[i].pct
            if (pct < 6 || i === topIdx) return
            const props = (arc as unknown as { getProps: (keys: string[], final: boolean) => Record<string, number> }).getProps(
              ['x', 'y', 'startAngle', 'endAngle', 'outerRadius'], true
            )
            const angle = (props.startAngle + props.endAngle) / 2
            const r = props.outerRadius + 14
            const px = props.x + Math.cos(angle) * r
            const py = props.y + Math.sin(angle) * r
            ctx.save()
            ctx.fillStyle = textColor
            ctx.font = `500 11px ${getComputedStyle(el).fontFamily}`
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.fillText(`${Math.round(pct)}%`, px, py)
            ctx.restore()
          })
        },
      }],
    }

    if (chartRef.current) chartRef.current.destroy()
    chartRef.current = new Chart(canvasRef.current, config)
    return () => { chartRef.current?.destroy() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, tab, period, curY, curM, displayCurrency, rateInfo.rate])

  // Mantém o mês escolhido visível (ao centro) no carrossel.
  useEffect(() => {
    const strip = carouselRef.current
    const on = strip?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!strip || !on) return
    const left = on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    strip.scrollTo({ left, behavior: reduce ? 'auto' : 'smooth' })
  }, [curY, curM])

  const strip = carouselMonths(allTxns, curY, curM)
  const thisYear = new Date().getFullYear()
  const stepMonth = (d: number) => {
    const i = strip.findIndex(x => x.y === curY && x.m === curM) + d
    if (i >= 0 && i < strip.length) setSel(strip[i])
  }
  const chooseTab = (t: Tab) => { setTab(t); if (t !== 'net') setKind(t === 'out' ? 'despesas' : 'receitas') }

  return (
    <div className="ds-scope cat-screen">
      <div className="screen-top">
        <button className="screen-back" onClick={onBack} aria-label="voltar"><ChevronLeft size={20} /></button>
        <h1 className="screen-title">Análise</h1>
        <button className="desktop-add-btn" style={{ marginLeft: 'auto' }} onClick={onAdd}>
          <Plus size={16} /> {addLabel}
        </button>
      </div>

      {/* Carrossel de meses: desliza no iPhone; setas a partir de 1024px */}
      <div className="month-carousel">
        <button className="month-carousel-step" onClick={() => stepMonth(-1)} aria-label="mês anterior"><ChevronLeft size={16} /></button>
        <div className="month-carousel-strip" ref={carouselRef} role="group" aria-label="Mês">
          {strip.map(x => {
            const on = x.y === curY && x.m === curM
            return (
              <button key={`${x.y}-${x.m}`} type="button" className="month-chip" aria-pressed={on}
                aria-label={`${MN[x.m]} ${x.y}`} onClick={() => setSel(x)}>
                {capitalize(MN[x.m].slice(0, 3))}{x.y !== thisYear && <span className="month-chip-year">{x.y}</span>}
              </button>
            )
          })}
        </div>
        <button className="month-carousel-step" onClick={() => stepMonth(1)} aria-label="mês seguinte"><ChevronRight size={16} /></button>
      </div>

      <div className="cat-period">
        <span className="ds-label">{range}</span>
        <PillSelector label="Meses incluídos" value={String(period) as '1' | '3' | '6'} onChange={v => setPeriod(Number(v) as Period)} options={PERIOD_OPTS} />
      </div>

      <section className="ds-card cat-summary" aria-label="Resumo do período">
        <UnderlineTabs label="Resumo do período" value={tab} onChange={chooseTab} tabs={TABS} />
        <div className="cat-summary-val" role="tabpanel">
          {tab === 'out' && <Amount value={tOut} currency={displayCurrency} size="l" />}
          {tab === 'in' && <Amount value={tIn} currency={displayCurrency} size="l" />}
          {tab === 'net' && <Amount value={tNet} currency={displayCurrency} size="l" sign="always" tone="auto" />}
        </div>
        {tab === 'net' && (
          <div className="cat-net-rows">
            <div><span className="ds-label">Entradas</span><Amount value={tIn} currency={displayCurrency} /></div>
            <div><span className="ds-label">Saídas</span><Amount value={-tOut} currency={displayCurrency} /></div>
          </div>
        )}
      </section>

      {tab !== 'net' && (rows.length === 0 ? (
        <EmptyState title={`Sem ${kind} neste período`} />
      ) : (
        <div className="cat-detail-grid">
          <div className="ds-card donut-wrap">
            <canvas ref={canvasRef} role="img" aria-label={`${capitalize(kind)} por categoria`} />
            {topRow && (
              <div className="donut-center">
                <span className="donut-center-lbl">{catLabel(topRow.k)}</span>
                <span className="donut-center-pct">{Math.round(topRow.pct)}%</span>
              </div>
            )}
          </div>

          <div className="catlist-col">
            <div className="slbl">{kind === 'despesas' ? 'Saídas' : 'Entradas'} por categoria</div>
            <CategoryList rows={rows} currency={displayCurrency} />
          </div>
        </div>
      ))}
    </div>
  )
}
