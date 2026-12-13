'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Chart, registerables } from 'chart.js'
import { ChevronLeft, ChevronRight, Check, ArrowDown, ArrowUp } from 'lucide-react'
import { Transaction, Account, Currency, RateInfo, RecurringPayment } from '@/lib/types'
import { MN } from '@/lib/constants'
import { convert, fmtMoney, formatDateLong } from '@/lib/currency'
import { capitalize } from '@/lib/text'
import { accountTypeIcon } from '@/lib/iconMap'
import IconBox from '@/components/ui/IconBox'
import { occurrencesInOffsetRange, isPaid, relativeDayLabel, Occurrence } from '@/lib/recurring'
import { computeMonthForecast } from '@/lib/forecast'
import { PendingByAccount, computeAccountBalance, isCountedTxn, pendingOf } from '@/lib/balance'
import { getPaymentIcon } from '@/lib/icons'
import { toneOf } from '@/lib/palette'
import { resolveCssColor, withAlpha } from '@/lib/theme'
import Money from '@/components/Money'
import CategoryList from '@/components/CategoryList'
import Amount from '@/components/ui/Amount'
import DeltaChip from '@/components/ui/DeltaChip'
import PillSelector, { PERIOD_OPTIONS, Period } from '@/components/ui/PillSelector'
import AreaChart from '@/components/ui/AreaChart'
import { formatAmount } from '@/lib/format'
import { availableBalanceHistory, periodChange } from '@/lib/balanceHistory'
import { categoryRows } from '@/lib/categoryRows'

interface Props {
  accs: Account[]
  allData: Transaction[]
  txns: Transaction[]
  recurring: RecurringPayment[]
  curY: number
  curM: number
  onChangeMonth: (delta: number) => void
  displayCurrency: Currency
  onToggleDisplayCurrency: () => void
  rateInfo: RateInfo
  onOpenView: (view: 'categorias' | 'historico' | 'calendario') => void
  onOpenSheet: (sheet: 'previsao') => void
  onOpenPatrimonio: () => void
  onMarkPaid: (payment: RecurringPayment, dueDate: string) => void
  // Cartão da caixa de revisão (Open Banking), logo abaixo das contas.
  reviewSlot?: React.ReactNode
  // saídas do banco ainda sem visto, por conta (ver review.ts)
  pendingByAccount?: PendingByAccount
}

Chart.register(...registerables)

const WEEKDAYS_SHORT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

function todayMidnight(): Date {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

function addDays(base: Date, n: number): Date {
  const d = new Date(base)
  d.setDate(d.getDate() + n)
  return d
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function Disponivel({
  accs, allData, txns, recurring, curY, curM, onChangeMonth,
  displayCurrency, onToggleDisplayCurrency, rateInfo, onOpenView, onOpenSheet, onOpenPatrimonio, onMarkPaid, reviewSlot, pendingByAccount,
}: Props) {
  const weekRef = useRef<HTMLCanvasElement>(null)
  const weekChart = useRef<Chart | null>(null)
  const areaRef = useRef<HTMLCanvasElement>(null)
  const areaChart = useRef<Chart | null>(null)
  const rate = rateInfo.rate

  const toDisp = (amt: number, from: Currency) => convert(amt, from, displayCurrency, rate)

  // ---- saldo disponível: só contas banco + dinheiro (investimento e a
  // receber passaram a viver só na página Património) ----
  const disponivelAccs = accs.filter(a => a.type === 'bank' || a.type === 'cash')
  const total = disponivelAccs.reduce((s, a) => s + toDisp(computeAccountBalance(a, allData) + pendingOf(pendingByAccount, a.id), a.currency), 0)

  // ---- evolução do saldo disponível no período escolhido (gráfico do topo) ----
  const [period, setPeriod] = useState<Period>('1M')
  const today = dateKey(todayMidnight())
  const history = useMemo(
    () => availableBalanceHistory(accs, allData, displayCurrency, rate, period, today, pendingByAccount),
    [accs, allData, displayCurrency, rate, period, today, pendingByAccount],
  )
  const change = periodChange(history)
  const periodAria = PERIOD_OPTIONS.find(o => o.value === period)?.aria ?? ''

  // ---- despesas deste mês vs mês anterior (para a badge) ----
  function txnsForMonth(y: number, m: number) {
    return allData.filter(t => {
      const d = new Date(t.date + 'T00:00:00')
      return d.getFullYear() === y && d.getMonth() === m
    })
  }
  const despesasMes = Math.abs(txns.filter(t => isCountedTxn(t) && t.amt < 0).reduce((s, t) => s + toDisp(t.amt, t.currency), 0))
  let prevM = curM - 1, prevY = curY
  if (prevM < 0) { prevM = 11; prevY-- }
  const despesasMesAnterior = Math.abs(
    txnsForMonth(prevY, prevM).filter(t => isCountedTxn(t) && t.amt < 0).reduce((s, t) => s + toDisp(t.amt, t.currency), 0)
  )
  const pctChange = despesasMesAnterior > 0 ? ((despesasMes - despesasMesAnterior) / despesasMesAnterior) * 100 : null
  const despesasDesceram = pctChange !== null && pctChange < 0

  // ---- receitas/despesas/líquido/previsão do mês em navegação (cards "Estatísticas") ----
  const despesasBrowsed = despesasMes
  const receitasBrowsed = txns.filter(t => isCountedTxn(t) && t.amt > 0).reduce((s, t) => s + toDisp(t.amt, t.currency), 0)
  const liquido = receitasBrowsed - despesasBrowsed
  const forecastData = computeMonthForecast(txns, curY, curM, displayCurrency, rateInfo)
  const { forecast } = forecastData

  // ---- cores dos gráficos: tokens do design system lidos no próprio ecrã;
  // voltam a ser lidos quando o sistema muda entre claro e escuro ----
  const [scheme, setScheme] = useState(0)
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setScheme(n => n + 1)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // ---- gráfico semanal (sempre em tempo real — últimos 7 dias reais vs os 7 anteriores) ----
  useEffect(() => {
    if (!weekRef.current) return
    const tc = resolveCssColor(weekRef.current, '--ds-label', 'gray')
    const accentColor = resolveCssColor(weekRef.current, '--ds-accent', 'gray')
    const prevColor = withAlpha(tc, 0.35)

    const base = todayMidnight()
    const labels: string[] = []
    const current: number[] = []
    const previous: number[] = []
    for (let i = 6; i >= 0; i--) {
      const d = addDays(base, -i)
      labels.push(WEEKDAYS_SHORT[(d.getDay() + 6) % 7])
      const k = dateKey(d)
      const dPrev = addDays(d, -7)
      const kPrev = dateKey(dPrev)
      const spentOn = (key: string) => Math.abs(
        allData.filter(t => isCountedTxn(t) && t.date === key && t.amt < 0).reduce((s, t) => s + toDisp(t.amt, t.currency), 0)
      )
      current.push(spentOn(k))
      previous.push(spentOn(kPrev))
    }

    if (weekChart.current) weekChart.current.destroy()
    weekChart.current = new Chart(weekRef.current, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'Semana anterior', data: previous, backgroundColor: prevColor, borderRadius: 5, borderSkipped: false as const, barPercentage: 0.8, categoryPercentage: 0.7 },
          { label: 'Semana atual', data: current, backgroundColor: accentColor, borderRadius: 5, borderSkipped: false as const, barPercentage: 0.8, categoryPercentage: 0.7 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmtMoney(ctx.raw as number, displayCurrency)}` } },
        },
        scales: {
          // os 7 dias sempre visíveis (sem saltar etiquetas), incluindo o último
          x: { grid: { display: false }, border: { display: false }, ticks: { color: tc, font: { size: 11 }, autoSkip: false, maxRotation: 0 } },
          y: { display: false },
        },
      },
    })
    return () => { weekChart.current?.destroy() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allData, displayCurrency, rate, scheme])

  // ---- mini gráfico de área (gasto acumulado do mês em navegação — reaproveita
  // a mesma série usada na sheet "Previsão", para os números baterem sempre certo) ----
  useEffect(() => {
    if (!areaRef.current) return
    const accentColor = resolveCssColor(areaRef.current, '--ds-accent', 'gray')
    const points = forecastData.series.length ? forecastData.series : [0]

    if (areaChart.current) areaChart.current.destroy()
    areaChart.current = new Chart(areaRef.current, {
      type: 'line',
      data: {
        labels: points.map((_, i) => String(i + 1)),
        datasets: [{
          data: points, borderColor: accentColor,
          backgroundColor: ctx => {
            const area = ctx.chart.chartArea
            if (!area) return 'transparent'
            const g = ctx.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom)
            g.addColorStop(0, withAlpha(accentColor, 0.3))
            g.addColorStop(1, withAlpha(accentColor, 0))
            return g
          },
          fill: true, tension: 0.35, pointRadius: 0, borderWidth: 1.5,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: { x: { display: false }, y: { display: false } },
      },
    })
    return () => { areaChart.current?.destroy() }
  }, [forecastData.series, scheme])

  // ---- categorias com gastos no mês em navegação (= ecrã Categorias, 1M) ----
  const catRows = categoryRows(txns, 'despesas', displayCurrency, rate).rows

  // ---- próximos pagamentos (sempre em tempo real) — atrasados numa secção
  // própria com "Marcar como pago", tal como no ecrã Calendário ----
  const overdue = occurrencesInOffsetRange(recurring, -7, -1).filter(o => !isPaid(o.payment, o.date, allData))
  const upcoming = occurrencesInOffsetRange(recurring, 0, 6).slice(0, 3)

  function renderUpcomingRow(o: Occurrence, overdueStyle: boolean) {
    const paid = isPaid(o.payment, o.date, allData)
    const canMark = o.dayOffset <= 0
    const Icon = getPaymentIcon(o.payment.icon)
    return (
      <div key={`${o.payment.id}-${o.date}`} className={`up-row${overdueStyle ? ' overdue' : ''}${o.dayOffset === 0 ? ' is-today' : ''}`}>
        <IconBox icon={Icon} tone={toneOf(o.payment.color)} />
        <div className="up-main">
          <div className="up-name">{o.payment.name}</div>
          <div className="up-when">{relativeDayLabel(o.dayOffset)}</div>
        </div>
        <div className="up-amt"><Money amount={o.payment.amt} currency={o.payment.currency} /></div>
        {canMark && (
          paid
            ? <span className="up-paid"><Check size={16} className="inline-icon" aria-hidden="true" /> Pago</span>
            : <button className="up-pay ds-btn ds-btn--secondary" onClick={e => { e.stopPropagation(); onMarkPaid(o.payment, o.date) }}>Marcar como pago</button>
        )}
      </div>
    )
  }

  return (
    <div className="home ds-scope">
      <section className="ds-hero ds-glow ds-glow--bleed" aria-label="Saldo disponível">
        <div className="ds-label">Saldo disponível · {formatDateLong(new Date())}</div>
        <button type="button" className="ds-hero-amount" onClick={onToggleDisplayCurrency} aria-label={`${formatAmount(total, displayCurrency)}. Tocar para trocar € / CHF`}>
          <Amount value={total} currency={displayCurrency} size="xl" />
        </button>
        <div className="ds-hero-meta">
          <DeltaChip ratio={change ? change.ratio : null} label={`em ${periodAria}`} />
          {change && <Amount value={change.amount} currency={displayCurrency} sign="always" />}
          {change && <span className="ds-label">{periodAria}</span>}
        </div>
        <div className="ds-hero-chart">
          <AreaChart points={history} currency={displayCurrency} label={`Evolução do saldo disponível, ${periodAria}`} height={170} />
        </div>
        <PillSelector label="Período do gráfico" value={period} onChange={setPeriod} options={PERIOD_OPTIONS} />
        {pctChange !== null && (
          <div className={`ds-label ds-hero-note`}>
            {despesasDesceram ? <ArrowDown size={16} aria-hidden="true" /> : <ArrowUp size={16} aria-hidden="true" />}
            Despesas {Math.abs(Math.round(pctChange))}% {despesasDesceram ? 'abaixo' : 'acima'} do mês anterior
          </div>
        )}
      </section>

      <button className="disp-accounts-row" onClick={onOpenPatrimonio}>
        <div className="disp-accounts-chips">
          {disponivelAccs.map(a => <IconBox key={a.id} icon={accountTypeIcon(a.type).icon} compact className="disp-acc-chip" />)}
        </div>
        <span className="disp-accounts-label">{disponivelAccs.length} conta{disponivelAccs.length === 1 ? '' : 's'}</span>
        <ChevronRight size={16} className="ds-icon" aria-hidden="true" />
      </button>

      {reviewSlot}

      <button className="card week-card tap-card" onClick={() => onOpenView('historico')}>
        <div className="week-card-head">
          <div className="cl" style={{ marginBottom: 0 }}>Despesas — últimos 7 dias</div>
          <span className="week-tip">semana atual vs. anterior</span>
        </div>
        <div style={{ position: 'relative', height: 120 }}><canvas ref={weekRef} /></div>
      </button>

      <div className="stats-head">
        <div className="slbl">{capitalize(MN[curM])} {curY} · Estatísticas</div>
        <div className="stats-nav">
          <button onClick={() => onChangeMonth(-1)} aria-label="mês anterior"><ChevronLeft size={16} /></button>
          <button onClick={() => onChangeMonth(1)} aria-label="mês seguinte"><ChevronRight size={16} /></button>
        </div>
      </div>
      <div className="stats-scroll">
        <div className="card stat-card">
          <div className="cl">Líquido</div>
          <div className={`cv ${liquido >= 0 ? 'ds-num--pos' : 'ds-num--neg'}`}>
            <Money amount={liquido} currency={displayCurrency} compact showSign />
          </div>
        </div>
        <button className="card stat-card tap-card" onClick={() => onOpenSheet('previsao')}>
          <div className="cl">Previsão</div>
          <div className="cv"><Money amount={forecast} currency={displayCurrency} compact /></div>
        </button>
        <div className="card stat-card">
          <div className="cl">Despesas</div>
          <div className="cv"><Money amount={despesasBrowsed} currency={displayCurrency} compact /></div>
        </div>
        <div className="card stat-card">
          <div className="cl">Receitas</div>
          <div className="cv"><Money amount={receitasBrowsed} currency={displayCurrency} compact /></div>
        </div>
      </div>

      <div className="g2">
        <button className="card tap-card" onClick={() => onOpenView('historico')}>
          <div className="cl">Histórico</div>
          <div className="cv">{txns.length} <span className="ds-label">transações</span></div>
          <div className="mini-area-wrap"><canvas ref={areaRef} /></div>
        </button>
        <button className="card tap-card" onClick={() => onOpenView('categorias')}>
          <div className="cl">Categorias</div>
          {catRows.length === 0 ? (
            <div className="up-preview-empty">Sem despesas</div>
          ) : (
            <CategoryList rows={catRows} currency={displayCurrency} variant="plain" />
          )}
        </button>
      </div>

      <div className="card upcoming-card">
        <button className="lhdr lhdr-btn" onClick={() => onOpenView('calendario')}>
          <div className="cl" style={{ marginBottom: 0 }}>Próximos pagamentos</div>
          <ChevronRight size={16} className="ds-icon" aria-hidden="true" />
        </button>
        {overdue.length === 0 && upcoming.length === 0 ? (
          <div className="up-preview-empty">Sem pagamentos agendados</div>
        ) : (
          <>
            {overdue.length > 0 && (
              <div className="rp-overdue-block">
                <div className="rp-overdue-lbl">Em atraso</div>
                {overdue.map(o => renderUpcomingRow(o, true))}
              </div>
            )}
            {upcoming.map(o => renderUpcomingRow(o, false))}
          </>
        )}
      </div>
    </div>
  )
}
