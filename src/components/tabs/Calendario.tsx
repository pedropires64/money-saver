'use client'
import { useEffect, useState } from 'react'
import { Check, X, Plus } from 'lucide-react'
import { Account, Transaction, RecurringPayment, Currency, RateInfo, Frequency } from '@/lib/types'
import { MN, EXP, PAYMENT_COLORS, catLabel } from '@/lib/constants'
import { PAYMENT_ICONS, PAYMENT_ICON_KEYS, getPaymentIcon } from '@/lib/icons'
import { convert, fmtMoney } from '@/lib/currency'
import { daysInMonth, paymentsOnDay, monthlyEquivalent, occurrencesInOffsetRange, isPaid, relativeDayLabel, today, Occurrence } from '@/lib/recurring'
import { capitalize } from '@/lib/text'
import { TONES, toneOf, toneVar } from '@/lib/palette'
import IconBox from '@/components/ui/IconBox'
import Amount from '@/components/ui/Amount'
import { EmptyState } from '@/components/ui/States'
import Money from '@/components/Money'
import AmountInput from '@/components/AmountInput'
import { formatAmountInput, parseAmount } from '@/lib/money'

interface Props {
  payments: RecurringPayment[]
  allTxns: Transaction[]
  accs: Account[]
  curY: number
  curM: number // 0-11, como no resto da app
  displayCurrency: Currency
  rateInfo: RateInfo
  onAdd: (p: Omit<RecurringPayment, 'id'>) => void
  onUpdate: (id: string, patch: Partial<Omit<RecurringPayment, 'id'>>) => void
  onDelete: (id: string) => void
  onMarkPaid: (payment: RecurringPayment, dueDate: string) => void
  // Incrementado pelo botão + contextual (ver src/lib/contextualAdd.ts) para
  // abrir o formulário "Novo pagamento" a partir de fora deste ecrã.
  addTrigger: number
}

const WEEKDAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

interface FormState {
  name: string
  amt: string
  currency: Currency
  cat: string
  frequency: Frequency
  day: string
  month: string
  icon: string
  color: string
  active: boolean
  accountId: string
}

const EMPTY_FORM: FormState = {
  name: '', amt: '', currency: 'EUR', cat: EXP[0], frequency: 'monthly',
  day: '1', month: '1', icon: PAYMENT_ICON_KEYS[0], color: PAYMENT_COLORS[0], active: true, accountId: '',
}

function freqLabel(p: RecurringPayment): string {
  if (p.frequency === 'monthly') return `dia ${p.day}`
  return `${p.day} ${MN[(p.month || 1) - 1].slice(0, 3)}`
}

interface Cell { year: number; month: number; day: number; inMonth: boolean }

function buildGrid(year: number, month: number): Cell[] {
  const first = new Date(year, month - 1, 1)
  const firstWeekday = (first.getDay() + 6) % 7 // 0 = segunda
  const numDays = daysInMonth(year, month)
  const prevMonth = month === 1 ? 12 : month - 1
  const prevYear = month === 1 ? year - 1 : year
  const prevDays = daysInMonth(prevYear, prevMonth)
  const nextMonth = month === 12 ? 1 : month + 1
  const nextYear = month === 12 ? year + 1 : year

  const cells: Cell[] = []
  for (let i = 0; i < firstWeekday; i++) {
    cells.push({ year: prevYear, month: prevMonth, day: prevDays - firstWeekday + 1 + i, inMonth: false })
  }
  for (let d = 1; d <= numDays; d++) cells.push({ year, month, day: d, inMonth: true })
  let nd = 1
  while (cells.length % 7 !== 0) cells.push({ year: nextYear, month: nextMonth, day: nd++, inMonth: false })
  return cells
}

export default function Calendario({ payments, allTxns, accs, curY, curM, displayCurrency, rateInfo, onAdd, onUpdate, onDelete, onMarkPaid, addTrigger }: Props) {
  const month = curM + 1
  const [openDay, setOpenDay] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)

  // Abre o formulário quando o botão + contextual pede (ver addTrigger em
  // ExpenseTracker.tsx) — ajusta o estado durante o render em vez de um
  // efeito, para não disparar um setState síncrono dentro de useEffect.
  const [seenAddTrigger, setSeenAddTrigger] = useState(addTrigger)
  if (addTrigger !== seenAddTrigger) {
    setSeenAddTrigger(addTrigger)
    if (addTrigger > 0) { setForm(EMPTY_FORM); setAdding(true); setEditingId(null) }
  }

  useEffect(() => {
    function handleDocClick(e: MouseEvent) {
      if (!(e.target as HTMLElement).closest('.cal-day')) setOpenDay(null)
    }
    document.addEventListener('click', handleDocClick)
    return () => document.removeEventListener('click', handleDocClick)
  }, [])

  const t = today()
  const todayY = t.getFullYear(), todayM = t.getMonth() + 1, todayD = t.getDate()
  const cells = buildGrid(curY, month)

  const monthlyTotal = payments.filter(p => p.active).reduce((s, p) => s + convert(monthlyEquivalent(p), p.currency, displayCurrency, rateInfo.rate), 0)

  const overdue = occurrencesInOffsetRange(payments, -7, -1).filter(o => !isPaid(o.payment, o.date, allTxns))
  const upcoming = occurrencesInOffsetRange(payments, 0, 6)
  const upcomingTotal = upcoming.reduce((s, o) => s + convert(o.payment.amt, o.payment.currency, displayCurrency, rateInfo.rate), 0)

  function startAdd() {
    setForm(EMPTY_FORM)
    setAdding(true)
    setEditingId(null)
  }

  function startEdit(p: RecurringPayment) {
    setForm({
      name: p.name, amt: formatAmountInput(p.amt), currency: p.currency, cat: p.cat,
      frequency: p.frequency, day: String(p.day), month: String(p.month || 1),
      icon: p.icon, color: p.color, active: p.active, accountId: p.defaultAccountId || '',
    })
    setEditingId(p.id)
    setAdding(false)
  }

  function cancelForm() {
    setAdding(false)
    setEditingId(null)
  }

  function saveForm() {
    const name = form.name.trim()
    const amt = parseAmount(form.amt)
    if (!name || amt === null || amt <= 0) return
    const day = Math.min(31, Math.max(1, parseInt(form.day, 10) || 1))
    const payload: Omit<RecurringPayment, 'id'> = {
      name, amt, currency: form.currency, cat: form.cat, frequency: form.frequency,
      day, month: form.frequency === 'yearly' ? (parseInt(form.month, 10) || 1) : null,
      icon: form.icon, color: form.color, active: form.active, defaultAccountId: form.accountId || null,
    }
    if (editingId) onUpdate(editingId, payload)
    else onAdd(payload)
    cancelForm()
  }

  function handleDelete(p: RecurringPayment) {
    if (confirm(`Eliminar ${p.name}?`)) onDelete(p.id)
  }

  function renderOcc(o: Occurrence, overdueStyle: boolean) {
    const paid = isPaid(o.payment, o.date, allTxns)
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
            : <button className="up-pay ds-btn ds-btn--secondary" onClick={() => onMarkPaid(o.payment, o.date)}>Marcar como pago</button>
        )}
      </div>
    )
  }

  const formBlock = (
    <div className="rp-form">
      <div className="rp-form-row">
        <div><label>Nome</label><input type="text" value={form.name} autoFocus onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
        <div><label>Valor</label><AmountInput value={form.amt} onChange={v => setForm(f => ({ ...f, amt: v }))} /></div>
        <div><label>Moeda</label>
          <select value={form.currency} onChange={e => setForm(f => ({ ...f, currency: e.target.value as Currency }))}>
            <option value="EUR">EUR</option>
            <option value="CHF">CHF</option>
          </select>
        </div>
      </div>
      <div className="rp-form-row">
        <div><label>Categoria</label>
          <select value={form.cat} onChange={e => setForm(f => ({ ...f, cat: e.target.value }))}>
            {EXP.map(k => <option key={k} value={k}>{catLabel(k)}</option>)}
          </select>
        </div>
        <div><label>Frequência</label>
          <select value={form.frequency} onChange={e => setForm(f => ({ ...f, frequency: e.target.value as Frequency }))}>
            <option value="monthly">Mensal</option>
            <option value="yearly">Anual</option>
          </select>
        </div>
        <div><label>Dia</label><input type="number" min={1} max={31} value={form.day} onChange={e => setForm(f => ({ ...f, day: e.target.value }))} /></div>
        {form.frequency === 'yearly' && (
          <div><label>Mês</label>
            <select value={form.month} onChange={e => setForm(f => ({ ...f, month: e.target.value }))}>
              {MN.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </div>
        )}
      </div>
      <div className="rp-form-row">
        <div style={{ gridColumn: '1 / -1' }}>
          <label>Conta (usada por &quot;Marcar como pago&quot;)</label>
          <select value={form.accountId} onChange={e => setForm(f => ({ ...f, accountId: e.target.value }))}>
            <option value="">Sem conta</option>
            {accs.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
          </select>
        </div>
      </div>
      <div className="rp-form-row">
        <div style={{ gridColumn: '1 / -1' }}>
          <label>Ícone</label>
          <div className="rp-icon-grid">
            {PAYMENT_ICON_KEYS.map(k => {
              const I = PAYMENT_ICONS[k]
              return (
                <button key={k} type="button" className={`rp-icon-opt${form.icon === k ? ' on' : ''}`}
                  style={form.icon === k ? ({ '--tone': toneVar(toneOf(form.color)) } as React.CSSProperties) : undefined}
                  aria-label={`ícone ${k}`}
                  aria-pressed={form.icon === k}
                  onClick={() => setForm(f => ({ ...f, icon: k }))}>
                  <I size={16} aria-hidden="true" />
                </button>
              )
            })}
          </div>
        </div>
      </div>
      <div className="rp-form-row">
        <div style={{ gridColumn: '1 / -1' }}>
          <label>Cor</label>
          <div className="rp-color-grid">
            {/* 10 tons da paleta; uma cor já gravada fora da paleta aparece
                no tom mais próximo e só muda se outro tom for escolhido */}
            {TONES.map(t => {
              const on = toneOf(form.color) === t.key
              return (
                <button key={t.key} type="button" className={`rp-color-opt${on ? ' on' : ''}`} style={{ background: toneVar(t.key) }}
                  aria-label={`cor ${t.label}`} aria-pressed={on}
                  onClick={() => { if (!on) setForm(f => ({ ...f, color: t.dark })) }} />
              )
            })}
          </div>
        </div>
      </div>
      <div className="rp-form-actions">
        <button className="aok" onClick={saveForm}><Check size={16} /> Guardar</button>
        <button className="acancel" onClick={cancelForm}><X size={16} /> Cancelar</button>
      </div>
    </div>
  )

  return (
    <div className="ds-scope cal-screen">
      <h2 className="cal-month">{capitalize(MN[curM])} {curY}</h2>
      <div className="card cal-card">
        <div className="cal-head">
          {WEEKDAYS.map(d => <div key={d}>{d}</div>)}
        </div>
        <div className="cal-grid">
          {cells.map(cell => {
            const key = `${cell.year}-${cell.month}-${cell.day}`
            const isToday = cell.year === todayY && cell.month === todayM && cell.day === todayD
            const due = paymentsOnDay(payments, cell.year, cell.month, cell.day)
            const visible = due.length > 3 ? due.slice(0, 2) : due
            const extra = due.length > 3 ? due.length - 2 : 0
            const dayLabel = due.length > 0
              ? `${cell.day} — ${due.map(p => `${p.name}, ${fmtMoney(p.amt, p.currency)}`).join('; ')}`
              : undefined
            return (
              <div key={key} className={`cal-day${cell.inMonth ? '' : ' out'}${openDay === key ? ' open' : ''}`}
                role={due.length > 0 ? 'button' : undefined}
                tabIndex={due.length > 0 ? 0 : undefined}
                aria-label={dayLabel}
                aria-expanded={due.length > 0 ? openDay === key : undefined}
                onClick={() => due.length > 0 && setOpenDay(openDay === key ? null : key)}
                onKeyDown={e => {
                  if (due.length === 0) return
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenDay(openDay === key ? null : key) }
                  if (e.key === 'Escape') setOpenDay(null)
                }}>
                <div className={`cal-num${isToday ? ' today' : ''}`}>{cell.day}</div>
                {due.length > 0 && (
                  <div className="cal-icons">
                    {visible.map(p => <span key={p.id} className="cal-dot" style={{ background: toneVar(toneOf(p.color)) }} />)}
                    {extra > 0 && <span className="cal-more">+{extra}</span>}
                  </div>
                )}
                {/* Versão desktop (≥1024px, ver globals.css): ponto + nome em vez
                    de só os pontos de cor — a célula tem espaço de sobra. */}
                {due.length > 0 && (
                  <div className="cal-day-names">
                    {visible.map(p => (
                      <div key={p.id} className="cal-day-name-row">
                        <span className="cal-dot" style={{ background: toneVar(toneOf(p.color)) }} />
                        <span className="cal-day-name-text">{p.name}</span>
                      </div>
                    ))}
                    {extra > 0 && <span className="cal-more">+{extra}</span>}
                  </div>
                )}
                {due.length > 0 && (
                  <div className="cal-tip">
                    {due.map(p => <div key={p.id}>{p.name} — <Money amount={p.amt} currency={p.currency} /></div>)}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      <div className="slbl">Próximos pagamentos</div>
      <div className="card up-card">
        {overdue.length === 0 && upcoming.length === 0 ? (
          <EmptyState title="Sem pagamentos nos próximos 7 dias" />
        ) : (
          <>
            {overdue.length > 0 && (
              <div className="rp-overdue-block">
                <div className="rp-overdue-lbl">Em atraso</div>
                {overdue.map(o => renderOcc(o, true))}
              </div>
            )}
            {upcoming.map(o => renderOcc(o, false))}
          </>
        )}
        <div className="up-total"><span>Total nos próximos 7 dias</span><Amount value={upcomingTotal} currency={displayCurrency} /></div>
      </div>

      <div className="cal-group-head">
        <span className="slbl">Pagamentos recorrentes</span>
        <span className="cal-group-total"><span className="ds-label">por mês</span> <Amount value={monthlyTotal} currency={displayCurrency} /></span>
      </div>
      <div className="rp-wrap">
        {payments.length === 0 && !adding && <EmptyState title="Ainda sem pagamentos recorrentes" text="Subscrições, renda, seguros: aparecem no calendário e nos próximos pagamentos." />}
        {payments.map(p => {
          if (editingId === p.id) return <div key={p.id}>{formBlock}</div>
          const Icon = getPaymentIcon(p.icon)
          return (
            <div key={p.id} className={`rp-row${p.active ? '' : ' is-paused'}`}>
              <IconBox icon={Icon} tone={toneOf(p.color)} />
              <button type="button" className="rp-main" onClick={() => startEdit(p)} aria-label={`editar ${p.name}`}>
                <span className="rp-name">{p.name}</span>
                <span className="rp-sub">
                  {catLabel(p.cat)} · {p.frequency === 'monthly' ? 'Mensal' : 'Anual'}, {freqLabel(p)}
                  {p.defaultAccountId && accs.find(a => a.id === p.defaultAccountId) && ` · ${accs.find(a => a.id === p.defaultAccountId)!.name}`}
                </span>
              </button>
              <div className="rp-right">
                <div className="rp-amt"><Money amount={p.amt} currency={p.currency} /></div>
                <button className="rp-toggle" onClick={() => onUpdate(p.id, { active: !p.active })} aria-pressed={p.active} aria-label={`${p.name}: ${p.active ? 'ativo, tocar para pausar' : 'pausado, tocar para ativar'}`}>{p.active ? 'Ativo' : 'Pausado'}</button>
              </div>
              <button className="adel" onClick={() => handleDelete(p)} aria-label={`eliminar ${p.name}`}><X size={16} /></button>
            </div>
          )
        })}
        {adding ? formBlock : (
          <button className="ar-add" onClick={startAdd}><Plus size={16} className="ds-icon ds-icon--accent" aria-hidden="true" />Adicionar pagamento</button>
        )}
      </div>
    </div>
  )
}
