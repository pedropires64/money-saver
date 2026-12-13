'use client'
import IconsPreview from './IconsPreview'
import { useMemo, useState } from 'react'
import { ArrowRight, Plus } from 'lucide-react'
import Amount from '@/components/ui/Amount'
import DeltaChip from '@/components/ui/DeltaChip'
import PillSelector, { PERIOD_OPTIONS, Period } from '@/components/ui/PillSelector'
import UnderlineTabs from '@/components/ui/UnderlineTabs'
import SparkLine from '@/components/ui/SparkLine'
import AreaChart, { ChartPoint } from '@/components/ui/AreaChart'
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States'
import { formatAmount, formatPercent } from '@/lib/format'

// Pré-visualização do design system (/design, só em desenvolvimento).
// Todos os valores são fictícios e gerados de forma determinística.

type Accent = 'champanhe' | 'ouro' | 'bronze'
type Theme = 'system' | 'dark' | 'light'
type Font = 'geist' | 'inter' | 'manrope'

const ACCENTS: { value: Accent; label: string; dark: string; light: string }[] = [
  { value: 'champanhe', label: 'Champanhe', dark: '#E3CBA0', light: '#7D6232' },
  { value: 'ouro', label: 'Ouro velho', dark: '#D4AF5A', light: '#7A5F12' },
  { value: 'bronze', label: 'Bronze', dark: '#D9A27A', light: '#8F4F25' },
]

const PERIOD_DAYS: Record<Period, number> = { '1D': 2, '7D': 7, '1M': 30, 'YTD': 340, '1A': 365, 'ALL': 900 }

// Série fictícia: tendência suave com oscilações (pseudo-aleatório com semente).
function series(days: number, start: number, drift: number, seed: number): ChartPoint[] {
  let s = seed
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5 }
  const out: ChartPoint[] = []
  const end = new Date(2026, 11, 5)
  let v = start
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(end); d.setDate(end.getDate() - i)
    v = v * (1 + drift / days) + rnd() * start * 0.012
    out.push({ date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, value: Math.round(v * 100) / 100 })
  }
  return out
}

const TOKENS: { group: string; items: { name: string; note: string }[] }[] = [
  { group: 'Superfícies', items: [
    { name: '--ds-bg', note: 'fundo (preto verdadeiro)' },
    { name: '--ds-surface-1', note: 'cartão' },
    { name: '--ds-surface-2', note: 'cartão elevado, pílula ativa' },
    { name: '--ds-border', note: 'borda 1px subtil' },
  ] },
  { group: 'Texto', items: [
    { name: '--ds-text', note: 'principal' },
    { name: '--ds-text-2', note: 'secundário, decimais' },
    { name: '--ds-label', note: 'rótulos' },
  ] },
  { group: 'Cor', items: [
    { name: '--ds-accent', note: 'destaque (único tom)' },
    { name: '--ds-pos', note: 'ganhos' },
    { name: '--ds-neg', note: 'perdas' },
    { name: '--ds-accent-soft', note: 'tinta de destaque' },
    { name: '--ds-warn', note: 'aviso (possível transferência), sempre com ícone' },
    { name: '--ds-warn-soft', note: 'tinta de aviso' },
  ] },
]

export default function DesignPreview() {
  const [accent, setAccent] = useState<Accent>('champanhe')
  const [theme, setTheme] = useState<Theme>('system')
  const [font, setFont] = useState<Font>('geist')
  const [period, setPeriod] = useState<Period>('1M')
  const [tab, setTab] = useState<'out' | 'in' | 'net'>('out')
  const [chartState, setChartState] = useState<'data' | 'one' | 'none' | 'loading' | 'error'>('data')

  const points = useMemo(() => series(PERIOD_DAYS[period], 182_400, period === '1D' ? 0.004 : 0.084, 7 + PERIOD_DAYS[period]), [period])
  const shown: ChartPoint[] = chartState === 'one' ? points.slice(-1) : chartState === 'none' ? [] : points
  const first = shown[0]?.value ?? 0
  const last = shown[shown.length - 1]?.value ?? 0
  const change = shown.length > 1 ? (last - first) / first : null
  const colorKey = `${accent}|${theme}`

  // variação de cada cartão calculada a partir da própria série (chip e linha batem certo)
  const categories = [
    { name: 'Contas', spark: series(30, 23_900, 0.03, 3).map(p => p.value) },
    { name: 'Investimentos', spark: series(30, 122_000, 0.084, 11).map(p => p.value) },
    { name: 'Bens', spark: [41_500, 41_500] },
    { name: 'Dívidas', spark: series(30, 15_650, -0.04, 5).map(p => -p.value) },
  ].map(c => {
    const a = c.spark[0], b = c.spark[c.spark.length - 1]
    return { ...c, value: b, ratio: a === 0 ? null : (b - a) / Math.abs(a) }
  })

  return (
    <div className="ds-root ds-page" data-accent={accent} data-theme={theme === 'system' ? undefined : theme} data-font={font === 'geist' ? undefined : font}>
      <div className="ds-glow">
        <div className="ds-page-inner">
          <header style={{ marginBottom: 20 }}>
            <div className="ds-label">Pré-visualização · só em desenvolvimento</div>
            <h1 className="ds-title" style={{ fontSize: 26, marginTop: 4 }}>Design system</h1>
          </header>

          {/* Controlos ao vivo */}
          <section className="ds-card" style={{ display: 'grid', gap: 14 }} aria-label="Opções da pré-visualização">
            <div>
              <div className="ds-label" style={{ marginBottom: 4 }}>Destaque</div>
              <PillSelector label="Cor de destaque" value={accent} onChange={setAccent} options={ACCENTS.map(a => ({ value: a.value, label: a.label }))} />
            </div>
            <div>
              <div className="ds-label" style={{ marginBottom: 4 }}>Modo</div>
              <PillSelector label="Modo" value={theme} onChange={setTheme} options={[{ value: 'system', label: 'Sistema' }, { value: 'dark', label: 'Escuro' }, { value: 'light', label: 'Claro' }] as const} />
            </div>
            <div>
              <div className="ds-label" style={{ marginBottom: 4 }}>Fonte dos números</div>
              <PillSelector label="Fonte" value={font} onChange={setFont} options={[{ value: 'geist', label: 'Geist' }, { value: 'inter', label: 'Inter' }, { value: 'manrope', label: 'Manrope' }] as const} />
            </div>
          </section>

          {/* a. Ecrã principal */}
          <Section title="Ecrã principal">
            <div className="ds-label">Património total</div>
            {chartState === 'loading' ? (
              <div style={{ display: 'grid', gap: 10, marginTop: 8 }}>
                <Skeleton width="70%" height={46} />
                <Skeleton width={90} height={24} radius={999} />
                <Skeleton height={180} radius={16} />
              </div>
            ) : (
              <>
                <div style={{ marginTop: 4 }}><Amount value={last || 182_400} currency="EUR" size="xl" /></div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                  <DeltaChip ratio={change} label="no período" />
                  {change !== null && <span className="ds-label">{formatAmount(last - first, 'EUR', { sign: 'always' })} · {PERIOD_OPTIONS.find(o => o.value === period)?.aria}</span>}
                </div>
                <div style={{ margin: '18px -4px 4px' }}>
                  {chartState === 'error'
                    ? <ErrorState text="Verifica a ligação e tenta outra vez." onRetry={() => setChartState('data')} />
                    : <AreaChart points={shown} currency="EUR" label={`Evolução do património, ${PERIOD_OPTIONS.find(o => o.value === period)?.aria}`} colorKey={colorKey} />}
                </div>
              </>
            )}
            <PillSelector label="Período" value={period} onChange={setPeriod} options={PERIOD_OPTIONS} />
            <div className="ds-label" style={{ marginTop: 10 }}>Estado do gráfico (teste)</div>
            <PillSelector wrap label="Estado do gráfico" value={chartState} onChange={setChartState} options={[
              { value: 'data', label: 'Dados' }, { value: 'one', label: '1 ponto' }, { value: 'none', label: 'Vazio' },
              { value: 'loading', label: 'A carregar' }, { value: 'error', label: 'Erro' },
            ] as const} />
          </Section>

          {/* b. Cartões por categoria */}
          <Section title="Cartões com sparkline">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {categories.map(c => (
                <div key={c.name} className="ds-card" style={{ padding: 14 }}>
                  <div className="ds-label">{c.name}</div>
                  <div style={{ marginTop: 6 }}><Amount value={c.value} currency="EUR" size="m" decimals={0} /></div>
                  <div style={{ margin: '10px 0 8px' }}><SparkLine values={c.spark} change={c.ratio} label={`${c.name}: evolução no último mês`} /></div>
                  <DeltaChip ratio={c.ratio} label="no último mês" />
                </div>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
              <div className="ds-card" style={{ padding: 14 }}><div className="ds-label">Sparkline com 1 ponto</div><SparkLine values={[100]} label="um ponto" /></div>
              <div className="ds-card" style={{ padding: 14 }}><div className="ds-label">Sparkline sem pontos</div><SparkLine values={[]} label="sem pontos" /></div>
            </div>
          </Section>

          {/* c. Separadores */}
          <Section title="Separadores com sublinhado">
            <UnderlineTabs label="Resumo do mês" value={tab} onChange={setTab} tabs={[{ value: 'out', label: 'Saídas' }, { value: 'in', label: 'Entradas' }, { value: 'net', label: 'Saldo' }] as const} />
            <div style={{ paddingTop: 14 }}>
              <Amount value={tab === 'out' ? -2_184.37 : tab === 'in' ? 3_250 : 1_065.63} currency="EUR" size="l" sign={tab === 'net' ? 'always' : 'auto'} tone={tab === 'net' ? 'auto' : 'none'} />
            </div>
          </Section>

          {/* Tipografia */}
          <Section title="Tipografia">
            <div style={{ display: 'grid', gap: 14 }}>
              <Spec name="Número XL · 46px · peso 200"><Amount value={1_234_567.89} currency="EUR" size="xl" /></Spec>
              <Spec name="Número L · 28px · peso 300"><Amount value={24_318.4} currency="EUR" size="l" /></Spec>
              <Spec name="Número M · 17px · peso 400"><Amount value={-1_234.5} currency="CHF" size="m" /></Spec>
              <Spec name="Algarismos tabulares (alinhados)">
                <div style={{ display: 'grid', justifyItems: 'end' }}>
                  {[1_111.11, 8_888.88, 10_000, 47.1].map(v => <Amount key={v} value={v} currency="EUR" size="m" />)}
                </div>
              </Spec>
              <Spec name="Variações"><span className="ds-num ds-num--m">{formatPercent(0.084)} · {formatPercent(-0.021)} · {formatPercent(0)}</span></Spec>
              <Spec name="Rótulo · 12px · peso 500"><span className="ds-label">Saldo disponível</span></Spec>
            </div>
          </Section>

          {/* Chips e botões */}
          <Section title="Chips e botões">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <DeltaChip ratio={0.084} /><DeltaChip ratio={-0.021} /><DeltaChip ratio={0} /><DeltaChip ratio={null} />
            </div>
            <div style={{ display: 'grid', gap: 10, marginTop: 16 }}>
              <button type="button" className="ds-btn ds-btn--primary ds-btn--block"><Plus size={17} aria-hidden="true" /> Nova transação</button>
              <button type="button" className="ds-btn ds-btn--secondary ds-btn--block">Ver detalhes <ArrowRight size={16} aria-hidden="true" /></button>
              <button type="button" className="ds-btn ds-btn--primary ds-btn--block" disabled>Desativado</button>
            </div>
          </Section>

          {/* Estados */}
          <Section title="Estados">
            <div className="ds-card ds-card--raised" style={{ padding: 0 }}><EmptyState title="Sem movimentos" text="Ainda não há transações neste mês." /></div>
            <div className="ds-card ds-card--raised" style={{ padding: 0, marginTop: 10 }}><ErrorState text="Não foi possível ligar ao servidor." onRetry={() => {}} /></div>
            <div className="ds-card" style={{ marginTop: 10, display: 'grid', gap: 10 }}>
              <Skeleton width="40%" /><Skeleton width="80%" height={28} /><Skeleton height={36} />
            </div>
          </Section>

          {/* Raios */}
          <Section title="Raios">
            <table className="ds-radius-table">
              <thead>
                <tr><th scope="col">Exemplo</th><th scope="col">Token</th><th scope="col">Valor</th><th scope="col">Onde</th></tr>
              </thead>
              <tbody>
                {RADII.map(r => (
                  <tr key={r.token}>
                    <td><span aria-hidden="true" className="ds-radius-sample" style={{ borderRadius: `var(${r.token})` }} /></td>
                    <td className="ds-radius-token">{r.token}</td>
                    <td className="ds-radius-val">{r.value}</td>
                    <td className="ds-label">{r.where}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="ds-label" style={{ marginTop: 10 }}>Nenhum cartão passa de 20px, no iPhone nem no iPad.</div>
          </Section>

          {/* Ícones: proposta do novo perfil (grelha, contentores, paleta, antes/depois) */}
          <IconsPreview />

          {/* Tokens */}
          <Section title="Tokens">
            {TOKENS.map(g => (
              <div key={g.group} style={{ marginBottom: 14 }}>
                <div className="ds-label" style={{ marginBottom: 8 }}>{g.group}</div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {g.items.map(t => (
                    <div key={t.name} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span aria-hidden="true" style={{ width: 36, height: 36, borderRadius: 'var(--ds-radius-inner)', background: `var(${t.name})`, boxShadow: 'inset 0 0 0 1px var(--ds-border-strong)', flexShrink: 0 }} />
                      <div><div style={{ fontSize: 13, fontFamily: 'var(--font-geist-mono), monospace' }}>{t.name}</div><div className="ds-label">{t.note}</div></div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div className="ds-label" style={{ marginBottom: 8 }}>Opções de destaque (escuro / claro)</div>
            <div style={{ display: 'grid', gap: 8 }}>
              {ACCENTS.map(a => (
                <div key={a.value} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span aria-hidden="true" style={{ width: 36, height: 36, borderRadius: 'var(--ds-radius-inner)', background: a.dark }} />
                  <span aria-hidden="true" style={{ width: 36, height: 36, borderRadius: 'var(--ds-radius-inner)', background: a.light }} />
                  <div><div style={{ fontSize: 14 }}>{a.label}</div><div className="ds-label">{a.dark} · {a.light}</div></div>
                </div>
              ))}
            </div>
          </Section>
        </div>
      </div>
    </div>
  )
}

const RADII = [
  { token: '--ds-radius-card', value: '20px', where: 'Cartões, folhas e modais' },
  { token: '--ds-radius-inner', value: '12px', where: 'Dentro dos cartões: campos, chips, botões pequenos, setas do mês' },
  { token: '--ds-radius-pill', value: '999px', where: 'Pílulas: abas, seletor de período, €⇄CHF, badges' },
  { token: '--ds-radius-btn', value: '999px', where: 'Botões principais e secundários' },
]

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ marginTop: 28 }} className="ds-enter">
      <h2 className="ds-label" style={{ fontSize: 13, marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{title}</h2>
      <div className="ds-card">{children}</div>
    </section>
  )
}

function Spec({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="ds-label" style={{ marginBottom: 4 }}>{name}</div>
      {children}
    </div>
  )
}
