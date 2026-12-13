'use client'
import {
  AlertCircle, AlertTriangle, ArrowDown, ArrowDownRight, ArrowLeftRight, ArrowRight, ArrowUp, ArrowUpRight,
  Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Inbox, Loader2, Pencil, Plus,
  RefreshCw, RotateCw, Settings, Trash2, TriangleAlert, Undo2, Unlink, X, type LucideIcon,
} from 'lucide-react'
import IconBadge from '@/components/IconBadge'
import IconBox from '@/components/ui/IconBox'
import { CATS, PAYMENT_COLORS } from '@/lib/constants'
import { ADJUSTMENT_ICON, TRANSFER_ICON, accountTypeIcon, assetTypeIcon, categoryIcon, debtTypeIcon } from '@/lib/iconMap'
import { PAYMENT_ICONS } from '@/lib/icons'
import { TONES, categoryTone, toneOf, toneVar } from '@/lib/palette'
import { formatAmount } from '@/lib/format'
import { capitalize } from '@/lib/text'

// Pré-visualização do novo perfil dos ícones (só na /design): grelha com todos
// os ícones usados na app, contentores, paleta das categorias em escuro e
// claro, e o antes/depois de duas listas. Dados fictícios.

interface Cell { name: string; icon: LucideIcon; note?: string }

const GROUPS: { title: string; cells: Cell[] }[] = [
  { title: 'Categorias', cells: CATS.map(c => ({ name: capitalize(c.k), icon: categoryIcon(c.k).icon })) },
  {
    title: 'Contas, bens, dívidas e movimentos', cells: [
      { name: 'Banco', icon: accountTypeIcon('bank').icon },
      { name: 'Dinheiro', icon: accountTypeIcon('cash').icon },
      { name: 'Investimento', icon: accountTypeIcon('invest').icon },
      { name: 'A receber', icon: accountTypeIcon('receive').icon },
      { name: 'Imóvel', icon: assetTypeIcon('property').icon },
      { name: 'Veículo', icon: assetTypeIcon('vehicle').icon },
      { name: 'Relógio', icon: assetTypeIcon('watch').icon },
      { name: 'Outro bem', icon: assetTypeIcon('other').icon },
      { name: 'Crédito habitação', icon: debtTypeIcon('mortgage').icon },
      { name: 'Crédito auto', icon: debtTypeIcon('car_loan').icon },
      { name: 'Outra dívida', icon: debtTypeIcon('other').icon },
      { name: 'Transferência', icon: TRANSFER_ICON.icon },
      { name: 'Ajuste', icon: ADJUSTMENT_ICON.icon },
    ],
  },
  {
    title: 'Pagamentos recorrentes (escolhidos pelo utilizador)',
    cells: Object.entries(PAYMENT_ICONS).map(([k, icon]) => ({ name: k, icon, note: k === 'home' ? 'Home = House: passa a House, como nos bens' : undefined })),
  },
  {
    title: 'Navegação e botões', cells: [
      { name: 'Voltar', icon: ChevronLeft }, { name: 'Abrir', icon: ChevronRight },
      { name: 'Expandir', icon: ChevronDown }, { name: 'Recolher', icon: ChevronUp },
      { name: 'Fechar', icon: X }, { name: 'Adicionar', icon: Plus }, { name: 'Confirmar', icon: Check },
      { name: 'Editar', icon: Pencil }, { name: 'Apagar', icon: Trash2 }, { name: 'Definições', icon: Settings },
      { name: '€⇄CHF', icon: ArrowLeftRight }, { name: 'Atualizar', icon: RefreshCw },
      { name: 'Tentar de novo', icon: RotateCw, note: 'RotateCw ≈ RefreshCw: passa a RefreshCw' },
      { name: 'Desfazer', icon: Undo2 }, { name: 'Desligar', icon: Unlink }, { name: 'Seguinte', icon: ArrowRight },
      { name: 'Subida', icon: ArrowUp }, { name: 'Descida', icon: ArrowDown },
      { name: 'Variação +', icon: ArrowUpRight }, { name: 'Variação −', icon: ArrowDownRight },
    ],
  },
  {
    title: 'Estados e avisos', cells: [
      { name: 'Vazio', icon: Inbox }, { name: 'A carregar', icon: Loader2 }, { name: 'Pendente', icon: Clock },
      { name: 'Erro', icon: AlertCircle },
      { name: 'Aviso', icon: TriangleAlert },
      { name: 'Aviso (2)', icon: AlertTriangle, note: 'AlertTriangle = TriangleAlert (nome antigo): passa a TriangleAlert' },
    ],
  },
]

// Listas de exemplo (fictícias)
const CAT_ROWS: { k: string; v: number }[] = [
  { k: 'comida', v: 286.4 }, { k: 'jantares', v: 142.1 }, { k: 'combustível', v: 98.75 },
  { k: 'subscrições', v: 54.97 }, { k: 'cafés', v: 23.6 }, { k: 'casa', v: 410 },
]
const PAY_ROWS: { name: string; when: string; v: number; icon: string; color: string }[] = [
  { name: 'Ginásio', when: 'amanhã', v: 39.9, icon: 'dumbbell', color: '#1D9E75' },
  { name: 'Streaming', when: 'daqui a 3 dias', v: 13.99, icon: 'tv', color: '#E24B4A' },
  { name: 'Seguro da casa', when: 'daqui a 5 dias', v: 21.4, icon: 'shield', color: '#EF9F27' },
  { name: 'Telemóvel', when: 'daqui a 8 dias', v: 15, icon: 'smartphone', color: '#378ADD' },
  { name: 'Música', when: 'daqui a 12 dias', v: 10.99, icon: 'music', color: '#7F77DD' },
]

export default function IconsPreview() {
  const total = CAT_ROWS.reduce((s, r) => s + r.v, 0)
  return (
    <>
      <Block title="Ícones usados na app">
        <p className="ds-label" style={{ marginBottom: 12 }}>
          Todos vêm do lucide-react (um só conjunto de linha). Sem emoji nem ícones preenchidos. Aqui já com o traço novo: 1,5px a 24px, 1,25px a 20 e a 16px.
          Em vermelho: nomes repetidos para o mesmo desenho, que passam a um só.
        </p>
        {GROUPS.map(g => (
          <div key={g.title} style={{ marginBottom: 14 }}>
            <div className="ds-compare-label">{g.title}</div>
            <div className="ds-icon-grid">
              {g.cells.map(c => (
                <div key={g.title + c.name} className={`ds-icon-cell${c.note ? ' ds-icon-cell--warn' : ''}`} title={c.note}>
                  <c.icon size={24} className="ds-icon ds-icon--active" aria-hidden="true" />
                  <span>{c.name}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </Block>

      <Block title="Tamanhos, traço e cor">
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 22, flexWrap: 'wrap' }}>
          {[16, 20, 24].map(s => (
            <div key={s} style={{ display: 'grid', justifyItems: 'center', gap: 6 }}>
              <RefreshCw size={s} className="ds-icon ds-icon--active" aria-hidden="true" />
              <span className="ds-label">{s}px · traço {Math.max(1.25, 1.5 * s / 24).toLocaleString('pt-PT')}px</span>
            </div>
          ))}
          <div style={{ display: 'grid', justifyItems: 'center', gap: 6 }}>
            <Settings size={20} className="ds-icon" aria-hidden="true" /><span className="ds-label">por defeito</span>
          </div>
          <div style={{ display: 'grid', justifyItems: 'center', gap: 6 }}>
            <Settings size={20} className="ds-icon ds-icon--active" aria-hidden="true" /><span className="ds-label">selecionado</span>
          </div>
          <div style={{ display: 'grid', justifyItems: 'center', gap: 6 }}>
            <Plus size={20} className="ds-icon ds-icon--accent" aria-hidden="true" /><span className="ds-label">ação</span>
          </div>
        </div>
      </Block>

      <Block title="Contentores">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <Labeled label="Neutro 40"><IconBox icon={accountTypeIcon('bank').icon} /></Labeled>
          <Labeled label="Neutro 32"><IconBox icon={accountTypeIcon('bank').icon} compact /></Labeled>
          <Labeled label="Categoria 40"><IconBox icon={categoryIcon('comida').icon} tone={categoryTone('comida')} /></Labeled>
          <Labeled label="Categoria 32"><IconBox icon={categoryIcon('comida').icon} tone={categoryTone('comida')} compact /></Labeled>
          <Labeled label="Pagamento 40"><IconBox icon={PAYMENT_ICONS.tv} tone={toneOf('#378ADD')} /></Labeled>
        </div>
        <p className="ds-label" style={{ marginTop: 10 }}>
          Contas, bens e dívidas: neutro (cartão de nível 2 e borda de 1px). Categorias e pagamentos: a cor a 12% e o ícone nessa cor.
        </p>
      </Block>

      <Block title="Paleta das categorias e dos pagamentos">
        <div className="ds-swatches">
          {(['dark', 'light'] as const).map(mode => (
            <div key={mode} className={`ds-swatch-panel ${mode === 'dark' ? 'ds-force-dark' : 'ds-force-light'}`}>
              <div className="ds-label">{mode === 'dark' ? 'Escuro' : 'Claro'}</div>
              {TONES.map(t => (
                <div key={t.key} className="ds-swatch-row">
                  <IconBox icon={categoryIcon('outros').icon} tone={t.key} compact />
                  <span style={{ color: toneVar(t.key) }}>{t.label}</span>
                  <code>{mode === 'dark' ? t.dark : t.light}{t.key !== 'ardosia' && mode === 'dark' ? ` · ${t.hue}°` : ''}</code>
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="ds-label" style={{ marginTop: 10 }}>
          Tom (H OKLCH) de cada cor: todos a ≥ 30° do verde de ganhos (≈160°) e do vermelho de perdas (≈25°), e a ≥ 40° do champanhe (≈80°).
        </p>
        <div className="ds-compare-label" style={{ marginTop: 14 }}>Ganhos e perdas, para comparar</div>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <span className="ds-swatch-row"><span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: 4, background: 'var(--ds-pos)' }} />Ganho</span>
          <span className="ds-swatch-row"><span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: 4, background: 'var(--ds-neg)' }} />Perda</span>
          <span className="ds-swatch-row"><span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: 4, background: 'var(--ds-accent)' }} />Champanhe</span>
        </div>
        <div className="ds-compare-label" style={{ marginTop: 14 }}>Cores gravadas → tom mostrado (os dados não mudam)</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
          {[...new Set([...PAYMENT_COLORS, ...CATS.map(c => c.c)])].map(h => (
            <div key={h} className="ds-swatch-row">
              <span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: 4, background: h }} />
              <span className="ds-label">→</span>
              <span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: 4, background: toneVar(toneOf(h)) }} />
              <span>{TONES.find(t => t.key === toneOf(h))?.label}</span>
            </div>
          ))}
        </div>
      </Block>

      <Block title="Antes e depois: lista de categorias">
        <div className="ds-compare">
          <div>
            <div className="ds-compare-label">Antes</div>
            <div className="ds-list">
              {CAT_ROWS.map(r => (
                <div key={r.k} className="ds-list-row">
                  <IconBadge spec={categoryIcon(r.k)} size="md" />
                  <div className="ds-list-main"><div className="ds-list-name">{capitalize(r.k)}</div></div>
                  <span className="ds-list-pct">{Math.round((r.v / total) * 100)}%</span>
                  <span className="ds-list-val">{formatAmount(r.v, 'EUR')}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <div className="ds-compare-label">Depois</div>
            <div className="ds-list">
              {CAT_ROWS.map(r => (
                <div key={r.k} className="ds-list-row">
                  <IconBox icon={categoryIcon(r.k).icon} tone={categoryTone(r.k)} compact />
                  <div className="ds-list-main"><div className="ds-list-name">{capitalize(r.k)}</div></div>
                  <span className="ds-list-pct">{Math.round((r.v / total) * 100)}%</span>
                  <span className="ds-list-val">{formatAmount(r.v, 'EUR')}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Block>

      <Block title="Antes e depois: próximos pagamentos">
        <div className="ds-compare">
          <div>
            <div className="ds-compare-label">Antes</div>
            <div className="ds-list">
              {PAY_ROWS.map(p => {
                const I = PAYMENT_ICONS[p.icon]
                return (
                  <div key={p.name} className="ds-list-row">
                    <span className="cal-icon" style={{ width: 26, height: 26, background: p.color }}><I size={14} color="currentColor" /></span>
                    <div className="ds-list-main"><div className="ds-list-name">{p.name}</div><div className="ds-list-sub">{p.when}</div></div>
                    <span className="ds-list-val">{formatAmount(p.v, 'EUR')}</span>
                  </div>
                )
              })}
            </div>
          </div>
          <div>
            <div className="ds-compare-label">Depois</div>
            <div className="ds-list">
              {PAY_ROWS.map(p => (
                <div key={p.name} className="ds-list-row">
                  <IconBox icon={PAYMENT_ICONS[p.icon]} tone={toneOf(p.color)} />
                  <div className="ds-list-main"><div className="ds-list-name">{p.name}</div><div className="ds-list-sub">{p.when}</div></div>
                  <span className="ds-list-val">{formatAmount(p.v, 'EUR')}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Block>
    </>
  )
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ marginTop: 28 }} className="ds-enter">
      <h2 className="ds-label" style={{ fontSize: 13, marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{title}</h2>
      <div className="ds-card">{children}</div>
    </section>
  )
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return <div style={{ display: 'grid', justifyItems: 'center', gap: 6 }}>{children}<span className="ds-label">{label}</span></div>
}
