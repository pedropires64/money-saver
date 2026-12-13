'use client'
import { useEffect, useRef, useState } from 'react'
import { Chart, registerables, ChartConfiguration } from 'chart.js'
import { Account, Currency, Position, PositionValueRecord, RateInfo, Transaction } from '@/lib/types'
import { computeGain, computeInvestedAmount, computeTotalValueHistory, positionTypeLabel } from '@/lib/positions'
import { fetchMarketData, MarketQuote, TrackedIndex } from '@/lib/marketData'
import { convert, toDMY } from '@/lib/currency'
import { resolveCssColor } from '@/lib/theme'
import Money from '@/components/Money'
import { computeAccountLiquidity } from '@/lib/balance'
import { ToneKey, toneVar } from '@/lib/palette'
import { formatNumber, formatPercent } from '@/lib/format'
import Amount from '@/components/ui/Amount'
import AreaChart from '@/components/ui/AreaChart'
import DeltaChip from '@/components/ui/DeltaChip'
import UnderlineTabs from '@/components/ui/UnderlineTabs'
import { EmptyState } from '@/components/ui/States'

Chart.register(...registerables)

interface Props {
  accs: Account[]
  positions: Position[]
  positionHistory: PositionValueRecord[]
  allTxns: Transaction[]
  displayCurrency: Currency
  rateInfo: RateInfo
  trackedIndices: TrackedIndex[]
  onOpenPosition: (id: string) => void
}

type DistKind = 'conta' | 'tipo'
const DIST_TABS = [{ value: 'conta', label: 'Por conta' }, { value: 'tipo', label: 'Por tipo' }] as const

// Tons da paleta para as fatias da distribuição, por ordem, alternando tons
// afastados para fatias vizinhas se distinguirem (sem roxo próprio).
const SLICE_TONES: ToneKey[] = ['azul', 'rosa', 'turquesa', 'ameixa', 'musgo', 'indigo', 'framboesa', 'petroleo', 'violeta', 'ardosia']

export default function Investimentos({ accs, positions, positionHistory, allTxns, displayCurrency, rateInfo, trackedIndices, onOpenPosition }: Props) {
  const [dist, setDist] = useState<DistKind>('conta')
  const [indexQuotes, setIndexQuotes] = useState<Record<string, MarketQuote | null>>({})
  const [marketConfigured, setMarketConfigured] = useState(true)
  const donutRef = useRef<HTMLCanvasElement>(null)
  const donutInst = useRef<Chart | null>(null)

  // Índices de mercado (ver src/lib/marketData.ts) — sem EODHD_API_KEY no
  // servidor, ou se a fonte falhar, os cards mostram "Sem dados".
  const indexSymbols = trackedIndices.map(i => i.symbol).join(',')
  useEffect(() => {
    fetchMarketData(indexSymbols.split(',').filter(Boolean)).then(res => {
      setMarketConfigured(res.configured)
      setIndexQuotes(res.data)
    })
  }, [indexSymbols])

  const investAccs = accs.filter(a => a.type === 'invest' && positions.some(p => p.accountId === a.id))
  const toDisp = (p: Position) => convert(p.currentValue, p.currency, displayCurrency, rateInfo.rate)

  const totalCurrent = positions.reduce((s, p) => s + toDisp(p), 0)
  const totalInvested = positions.reduce((s, p) => s + convert(computeInvestedAmount(p.id, allTxns), p.currency, displayCurrency, rateInfo.rate), 0)
  const totalGain = totalCurrent - totalInvested
  const totalGainPct = totalInvested > 0 ? (totalGain / totalInvested) * 100 : null

  const history = computeTotalValueHistory(positions, positionHistory, displayCurrency, rateInfo)

  const byAccount = investAccs.map((a, i) => ({
    key: a.id, label: a.name, tone: SLICE_TONES[i % SLICE_TONES.length],
    value: positions.filter(p => p.accountId === a.id).reduce((s, p) => s + toDisp(p), 0),
  })).filter(x => x.value > 0)

  const typeKeys = Array.from(new Set(positions.map(p => p.type)))
  const byType = typeKeys.map((t, i) => ({
    key: t, label: positionTypeLabel(t), tone: SLICE_TONES[i % SLICE_TONES.length],
    value: positions.filter(p => p.type === t).reduce((s, p) => s + toDisp(p), 0),
  })).filter(x => x.value > 0)

  const slices = dist === 'conta' ? byAccount : byType
  const sliceTotal = slices.reduce((s, x) => s + x.value, 0) || 1

  // ---- donut de distribuição (conta/tipo) ----
  useEffect(() => {
    if (!donutRef.current) return
    if (slices.length === 0) { donutInst.current?.destroy(); donutInst.current = null; return }
    const el = donutRef.current
    const textColor = resolveCssColor(el, '--ds-label', 'gray')
    const borderColor = resolveCssColor(el, '--ds-surface-1', 'black')

    const config: ChartConfiguration<'doughnut'> = {
      type: 'doughnut',
      data: {
        labels: slices.map(s => s.label),
        datasets: [{
          data: slices.map(s => s.value),
          backgroundColor: slices.map(s => resolveCssColor(el, `--ds-tone-${s.tone}`, 'gray')),
          borderColor, borderWidth: 2, borderRadius: 4, spacing: 0,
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
            const pct = (slices[i].value / sliceTotal) * 100
            if (pct < 6) return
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
    if (donutInst.current) donutInst.current.destroy()
    donutInst.current = new Chart(donutRef.current, config)
    return () => { donutInst.current?.destroy() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dist, positions, displayCurrency, rateInfo.rate])

  if (investAccs.length === 0) {
    return (
      <div className="home ds-scope inv-screen">
        <EmptyState title="Ainda sem posições" text="Cria uma conta de investimento em Património e acrescenta-lhe posições." />
      </div>
    )
  }

  const gainRatio = totalGainPct !== null ? totalGainPct / 100 : null
  const hasIndexData = marketConfigured && Object.values(indexQuotes).some(q => q !== null)

  return (
    <div className="home ds-scope inv-screen">
      <section className="ds-hero ds-glow ds-glow--bleed" aria-label="Valor investido">
        <div className="ds-label">Valor atual investido</div>
        <div className="ds-hero-amount">
          <Amount value={totalCurrent} currency={displayCurrency} size="xl" />
        </div>
        <div className="ds-hero-meta">
          <DeltaChip ratio={gainRatio} label="desde o investimento" />
          <Amount value={totalGain} currency={displayCurrency} sign="always" />
          <span className="ds-label">ganho total</span>
        </div>
        {history.length >= 2 && (
          <div className="ds-hero-chart">
            <AreaChart points={history} currency={displayCurrency} label="Evolução do valor investido" height={170} />
          </div>
        )}
      </section>

      {slices.length > 0 && (
        <section className="inv-dist" aria-label="Distribuição">
          <UnderlineTabs label="Distribuição" value={dist} onChange={setDist} tabs={DIST_TABS} />
          <div className="cat-detail-grid">
            <div className="ds-card donut-wrap">
              <canvas ref={donutRef} role="img" aria-label={`Distribuição ${dist === 'conta' ? 'por conta' : 'por tipo'}`} />
              <div className="donut-center">
                <Amount value={totalCurrent} currency={displayCurrency} size="m" decimals={0} />
                <span className="donut-center-lbl">investido</span>
              </div>
            </div>
            <div className="catlist">
              {slices.map(s => (
                <div className="catlist-row" key={s.key}>
                  <i className="inv-dot" style={{ background: toneVar(s.tone) }} aria-hidden="true" />
                  <span className="catlist-name">{s.label}</span>
                  <span className="catlist-pct">{Math.round((s.value / sliceTotal) * 100)}%</span>
                  <span className="catlist-val"><Money amount={s.value} currency={displayCurrency} /></span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Índices: só com cotações reais. Sem fonte de dados (EODHD_API_KEY no
          servidor; não se configura nas definições) a secção não aparece. */}
      {hasIndexData && (<>
      <div className="inv-section-head">
        <span className="slbl">Índices</span>
      </div>
      <div className="inv-indices">
        {trackedIndices.map(idx => {
          const quote = indexQuotes[idx.symbol]
          return (
            <div className="ds-card inv-index" key={idx.symbol}>
              <div className="ds-label">{idx.label}</div>
              {quote ? (
                <>
                  <div className="ds-num ds-num--m inv-index-price">{formatNumber(quote.price, 2)}</div>
                  <div className="inv-index-meta">
                    <DeltaChip ratio={quote.changePct / 100} label="hoje" />
                    {quote.stale && <span className="ds-label">{toDMY(quote.date)}</span>}
                  </div>
                </>
              ) : (
                <div className="inv-index-empty">Sem dados</div>
              )}
            </div>
          )
        })}
      </div>
      </>)}

      {investAccs.map(a => {
        const ownPositions = positions.filter(p => p.accountId === a.id)
        const liquidity = computeAccountLiquidity(a, allTxns, positions)
        return (
          <div key={a.id}>
            <div className="inv-section-head">
              <span className="slbl">{a.name}</span>
            </div>
            <div className="acc-wrap">
              {ownPositions.map(p => {
                const invested = computeInvestedAmount(p.id, allTxns)
                const gain = computeGain(p, allTxns)
                const sign = gain.amount > 0 ? 'pos' : gain.amount < 0 ? 'neg' : ''
                return (
                  <button key={p.id} className="ar2 ar2-btn" onClick={() => onOpenPosition(p.id)}>
                    <div className="ar2-main">
                      <div className="an">{p.name}</div>
                      <div className="ar2-meta-ro">{p.ticker ? p.ticker : 'Sem ticker'} · Investido <Money amount={invested} currency={p.currency} /></div>
                    </div>
                    <div className="ar2-right">
                      <div className="av ar2-val"><Money amount={p.currentValue} currency={p.currency} /></div>
                      <div className={`ar2-conv ${sign}`}>
                        <Money amount={gain.amount} currency={p.currency} showSign />
                        {gain.pct !== null && <> ({formatPercent(gain.pct / 100)})</>}
                      </div>
                    </div>
                  </button>
                )
              })}
              {Math.abs(liquidity) >= 0.005 && (
                <div className="ar2 inv-cash">
                  <div className="ar2-main">
                    <div className="an">Liquidez</div>
                    <div className="ar2-meta-ro">Dinheiro na conta, fora das posições</div>
                  </div>
                  <div className="ar2-right">
                    <div className="av ar2-val"><Money amount={liquidity} currency={a.currency} /></div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
