'use client'
import { useState } from 'react'
import { EmptyState } from '@/components/ui/States'
import { Check, ChevronDown, ChevronRight, ChevronUp, Clock, RefreshCw, TriangleAlert, Undo2, Unlink, Wrench } from 'lucide-react'
import { Account, Currency, RateInfo } from '@/lib/types'
import { CATS, catLabel } from '@/lib/constants'
import { toDMY } from '@/lib/currency'
import { categoryIcon, TRANSFER_ICON, txnIcon } from '@/lib/iconMap'
import {
  AcceptPayload, NewItemEdit, ReviewItem, ReviewState, acceptPayload, acceptableInBulk, defaultEdit, ignoreWarning, pendingOutflow,
} from '@/lib/review'
import { SpecIcon } from '@/components/ui/IconBox'
import Money from '@/components/Money'
import BottomSheet from '@/components/BottomSheet'
import { lastSyncLabel } from '@/components/ReviewCard'

// Caixa de revisão: movimentos do banco que só contam depois do visto.

interface Props {
  review: ReviewState
  accs: Account[]
  rateInfo: RateInfo
  displayCurrency: Currency
  canSync: boolean
  syncing: boolean
  lastSyncedAt: string | null
  onSync: () => void
  onAccept: (items: AcceptPayload[]) => void
  onIgnore: (bankIds: string[], notes: string | null) => void
  onUnignore: (bankIds: string[]) => void
  onRejectPair: (key: string) => void
  // correções de movimentos já decididos (ecrã à parte)
  correctionsCount: number
  correctionsDone: number
  onOpenCorrections: () => void
}

function iconFor(item: ReviewItem, edit: NewItemEdit | undefined) {
  if (item.kind === 'transfer') return TRANSFER_ICON
  if (item.kind === 'matched') return txnIcon(item.txn)
  if (item.kind === 'recurring') return categoryIcon(item.payment.cat)
  const e = edit ?? defaultEdit(item)
  return e.type === 'transfer' ? TRANSFER_ICON : categoryIcon(e.cat)
}

export default function Revisao({
  review, accs, rateInfo, displayCurrency, canSync, syncing, lastSyncedAt, onSync, onAccept, onIgnore, onUnignore, onRejectPair,
  correctionsCount, correctionsDone, onOpenCorrections,
}: Props) {
  const [edits, setEdits] = useState<Record<string, NewItemEdit>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [showIgnored, setShowIgnored] = useState(false)
  const [showPending, setShowPending] = useState(false)
  // aviso antes de ignorar (o saldo deixa de bater com o banco)
  const [confirmIgnore, setConfirmIgnore] = useState(false)

  const accName = (id: string | null) => (id ? accs.find(a => a.id === id)?.name ?? 'Conta' : 'Sem conta')
  const total = pendingOutflow(review.items, displayCurrency, rateInfo.rate)
  const open = review.items.find(i => i.key === openKey) ?? null
  const bulk = acceptableInBulk(review.items)

  function openItem(key: string | null) {
    setConfirmIgnore(false)
    setOpenKey(key)
  }

  function payloadFor(item: ReviewItem): AcceptPayload {
    return acceptPayload(item, accs, rateInfo.rate, item.kind === 'new' ? edits[item.key] ?? null : null, notes[item.key] ?? null)
  }

  function accept(item: ReviewItem) {
    openItem(null)
    onAccept([payloadFor(item)])
  }

  function acceptAll() {
    const n = bulk.length
    const skipped = review.items.length - n
    const extra = skipped > 0 ? ` (${skipped === 1 ? 'a possível transferência fica' : `as ${skipped} possíveis transferências ficam`} para confirmares)` : ''
    if (!confirm(`Dar visto a ${n} movimento${n === 1 ? '' : 's'}?${extra}`)) return
    onAccept(bulk.map(payloadFor))
  }

  function ignore(item: ReviewItem, confirmed = false) {
    if (!confirmed && ignoreWarning(item, accName)) {
      setConfirmIgnore(true)
      return
    }
    openItem(null)
    onIgnore(item.bank.map(b => b.id), (notes[item.key] ?? '').trim() || null)
  }

  function rejectPair(item: ReviewItem) {
    openItem(null)
    onRejectPair(item.key)
  }

  function subtitle(item: ReviewItem): string {
    const when = toDMY(item.date)
    if (item.kind === 'transfer') return `${accName(item.fromAccountId)} → ${accName(item.toAccountId)} · ${when}`
    return `${accName(item.accountId)} · ${when}`
  }

  function tag(item: ReviewItem, edit: NewItemEdit | undefined): string {
    if (item.kind === 'matched') return item.recurringName ? `Já registada · ${item.recurringName}` : 'Já registada'
    if (item.kind === 'recurring') return `Pagamento recorrente: ${item.payment.name}`
    if (item.kind === 'transfer') {
      const done = item.txn ? ' · já registada' : ''
      if (item.possible) return `Possível transferência${done}`
      if (item.source === 'topup') {
        const waiting = item.sides.length === 1 ? ` · à espera de ${accName(item.sides[0] === 'from' ? item.toAccountId : item.fromAccountId)}` : ''
        return `Carregamento${waiting}${done}`
      }
      if (item.source === 'rule') return `Transferência · conta própria${done}`
      return `Transferência${done}`
    }
    const e = edit ?? defaultEdit(item)
    return e.type === 'transfer' ? 'Transferência' : catLabel(e.cat)
  }

  function updateEdit(item: Extract<ReviewItem, { kind: 'new' }>, patch: Partial<NewItemEdit>) {
    setEdits(prev => ({ ...prev, [item.key]: { ...(prev[item.key] ?? defaultEdit(item)), ...patch } }))
  }

  return (
    <div className="ds-scope rev-screen">
      <div className="card rev-summary">
        <div className="rev-summary-main">
          <div className="cl">Por rever</div>
          <div className="cv"><Money amount={total} currency={displayCurrency} /></div>
          <div className="rev-summary-meta">
            {review.items.length} movimento{review.items.length === 1 ? '' : 's'}
            {lastSyncedAt && ` · ${lastSyncLabel(lastSyncedAt)}`}
          </div>
        </div>
        <div className="rev-summary-actions">
          {canSync && (
            <button className="bank-btn bank-btn--accent" onClick={onSync} disabled={syncing}>
              <RefreshCw size={16} aria-hidden="true" className={syncing ? 'bank-spin' : undefined} />
              {syncing ? 'A atualizar…' : 'Atualizar'}
            </button>
          )}
          {bulk.length > 1 && (
            <button className="bank-btn" onClick={acceptAll}><Check size={16} aria-hidden="true" /> Aceitar todas</button>
          )}
        </div>
      </div>

      {(correctionsCount > 0 || correctionsDone > 0) && (
        <button className="rev-corr" onClick={onOpenCorrections}>
          {correctionsCount > 0 ? <Wrench size={16} aria-hidden="true" /> : <Undo2 size={16} aria-hidden="true" />}
          <span className="rev-corr-text">
            {correctionsCount > 0
              ? `${correctionsCount} movimento${correctionsCount === 1 ? '' : 's'} já decidido${correctionsCount === 1 ? '' : 's'} por corrigir (carregamentos, contas próprias, transferências)`
              : `Correções feitas (${correctionsDone}) — ver ou desfazer`}
          </span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      )}

      {review.items.length === 0 ? (
        <div className="tbl"><EmptyState title="Nada por rever" text="Os movimentos novos do banco aparecem aqui para confirmares." /></div>
      ) : (
        <div className="tbl">
          {review.items.map(item => {
            const edit = item.kind === 'new' ? edits[item.key] : undefined
            const isTransfer = item.kind === 'transfer' || edit?.type === 'transfer'
            return (
              <div key={item.key} className="tr rev-tr">
                <button className="rev-open" onClick={() => openItem(item.key)} aria-label={`editar ${item.title}`}>
                  <SpecIcon spec={iconFor(item, edit)} compact />
                  <div className="rev-main">
                    <div className="tn">{item.kind === 'new' && edit ? edit.desc || item.title : item.title}</div>
                    <div className="tc">{subtitle(item)}</div>
                    <div className={`rev-tag rev-tag--${item.kind === 'transfer' && item.possible ? 'possible' : item.kind}`}>{item.kind === 'transfer' && item.possible && <TriangleAlert size={16} aria-hidden="true" />}{tag(item, edit)}</div>
                  </div>
                  <div className={`ta ${isTransfer ? '' : (item.amount < 0 ? 'neg' : 'pos')}`}>
                    <Money amount={item.kind === 'transfer' ? -item.amount : item.amount} currency={item.currency} showSign={!isTransfer} />
                  </div>
                </button>
                <button className="rev-check" onClick={() => accept(item)} aria-label={`dar visto a ${item.title}`}>
                  <Check size={20} />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {review.pending.length > 0 && (
        <>
          <button className="sheet-link" onClick={() => setShowPending(v => !v)}>
            Pendentes ({review.pending.length})
            {showPending ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
          {showPending && (
            <>
              <div className="bank-note">Movimentos ainda por lançar no banco. O visto fica disponível quando forem lançados; se o banco os cancelar ou mudar o valor, a linha acompanha.</div>
              <div className="tbl">
                {review.pending.map(p => (
                  <div key={p.key} className="tr rev-tr rev-tr--pending">
                    <div className="rev-open">
                      <span className="rev-pending-icon" aria-hidden="true"><Clock size={20} /></span>
                      <div className="rev-main">
                        <div className="tn">{p.title}</div>
                        <div className="tc">{accName(p.accountId)} · {toDMY(p.date)}</div>
                        <div className="rev-tag rev-tag--pending">Pendente</div>
                      </div>
                      <div className={`ta ${p.amount < 0 ? 'neg' : 'pos'}`}><Money amount={p.amount} currency={p.currency} showSign /></div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {review.unmapped > 0 && (
        <div className="bank-note">
          {review.unmapped} movimento{review.unmapped === 1 ? '' : 's'} em contas do banco por associar (ou numa moeda diferente da conta associada). Associa-as em Definições → Bancos.
        </div>
      )}

      {review.ignored.length > 0 && (
        <>
          <button className="sheet-link" onClick={() => setShowIgnored(v => !v)}>
            Ignorados ({review.ignored.length})
            {showIgnored ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
          {showIgnored && (
            <div className="tbl">
              {review.ignored.map(i => (
                <div key={i.key} className="tr rev-tr rev-tr--ignored">
                  <div className="rev-open">
                    <div className="rev-main">
                      <div className="tn">{i.title}</div>
                      <div className="tc">{[...new Set(i.accountIds.map(accName))].join(' ⇄ ')} · {toDMY(i.date)}</div>
                    </div>
                    <div className="ta">{i.bank.length > 1 ? `${i.bank.length} movimentos` : (i.bank[0].currency === 'EUR' || i.bank[0].currency === 'CHF')
                      ? <Money amount={i.bank[0].amount} currency={i.bank[0].currency} showSign />
                      : `${i.bank[0].amount} ${i.bank[0].currency}`}</div>
                  </div>
                  <button className="bank-btn" onClick={() => onUnignore(i.bank.map(b => b.id))} aria-label={`desfazer ignorar ${i.title}`}>
                    <Undo2 size={16} aria-hidden="true" /> Desfazer
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {open && (
        <BottomSheet title={open.title} onClose={() => openItem(null)}>
          <div className="txn-form rev-form">
            <div className="fld fld-full rev-facts">
              <div><Money amount={open.kind === 'transfer' ? -open.amount : open.amount} currency={open.currency} showSign /> · {subtitle(open)}</div>
              {open.bank.map(b => b.description && b.description !== open.title
                ? <div key={b.id} className="rev-desc">{b.description}</div> : null)}
              {open.kind === 'matched' && (
                <div className="rev-desc">Liga a «{open.txn.desc}» de {toDMY(open.txn.date)} — não cria outra transação.</div>
              )}
              {open.kind === 'transfer' && (
                <div className="rev-desc">
                  {open.txn ? `Liga a «${open.txn.desc}» de ${toDMY(open.txn.date)} — não cria outra transação.` : 'Cria uma transferência entre as duas contas.'}
                  {open.sides.length === 1 && open.source === 'topup' && ` Quando chegar o movimento de ${accName(open.sides[0] === 'from' ? open.toAccountId : open.fromAccountId)}, fica ligado a esta transferência.`}
                  {open.possible && ' O nome do titular não aparece em nenhum dos lados: confirma se é mesmo entre contas tuas.'}
                </div>
              )}
              {open.kind === 'recurring' && (
                <div className="rev-desc">Marca «{open.payment.name}» de {toDMY(open.dueDate)} como pago, com o valor do banco.</div>
              )}
            </div>

            {open.kind === 'new' && (() => {
              const e = edits[open.key] ?? defaultEdit(open)
              const others = accs.filter(a => a.id !== open.accountId)
              return (
                <>
                  <div className="fld fld-full">
                    <label htmlFor="rev-desc">Descrição</label>
                    <input id="rev-desc" type="text" value={e.desc} onChange={ev => updateEdit(open, { desc: ev.target.value })} />
                  </div>
                  <div className="fld">
                    <label htmlFor="rev-type">Tipo</label>
                    <select id="rev-type" value={e.type} onChange={ev => updateEdit(open, {
                      type: ev.target.value as NewItemEdit['type'],
                      otherAccountId: ev.target.value === 'transfer' ? (e.otherAccountId ?? others[0]?.id ?? null) : null,
                    })}>
                      <option value={open.amount < 0 ? 'expense' : 'income'}>{open.amount < 0 ? 'Despesa' : 'Receita'}</option>
                      <option value="transfer">Transferência</option>
                    </select>
                  </div>
                  {e.type === 'transfer' ? (
                    <div className="fld">
                      <label htmlFor="rev-other">{open.amount < 0 ? 'Para' : 'De'}</label>
                      <select id="rev-other" value={e.otherAccountId ?? ''} onChange={ev => updateEdit(open, { otherAccountId: ev.target.value || null })}>
                        {others.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
                      </select>
                    </div>
                  ) : (
                    <div className="fld">
                      <label htmlFor="rev-cat">Categoria</label>
                      <select id="rev-cat" value={e.cat} onChange={ev => updateEdit(open, { cat: ev.target.value })}>
                        {CATS.map(c => <option key={c.k} value={c.k}>{catLabel(c.k)}</option>)}
                      </select>
                    </div>
                  )}
                  <div className="fld fld-full">
                    <label htmlFor="rev-notes">Notas</label>
                    <input id="rev-notes" type="text" value={e.notes} onChange={ev => updateEdit(open, { notes: ev.target.value })} />
                  </div>
                </>
              )
            })()}

            {open.kind !== 'new' && (
              <div className="fld fld-full">
                <label htmlFor="rev-notes2">Notas</label>
                <input id="rev-notes2" type="text" value={notes[open.key] ?? ''} onChange={ev => setNotes(prev => ({ ...prev, [open.key]: ev.target.value }))} />
              </div>
            )}

            {confirmIgnore ? (
              <div className="fld-full rev-actions">
                <div className="rev-warn" role="alert">
                  <TriangleAlert size={16} aria-hidden="true" />
                  <span>{ignoreWarning(open, accName)} Ignorar na mesma?</span>
                </div>
                <button className="rev-secondary" onClick={() => ignore(open, true)}>Ignorar na mesma</button>
                <button className="rev-neutral" onClick={() => setConfirmIgnore(false)}>Cancelar</button>
              </div>
            ) : (
              <div className="fld-full rev-actions">
                <button className="msave rev-primary" onClick={() => accept(open)}>
                  <Check size={20} aria-hidden="true" /> {open.kind === 'transfer' && open.possible ? 'É transferência — dar visto' : 'Dar visto'}
                </button>
                {open.kind === 'transfer' && open.possible && (
                  <button className="rev-neutral" onClick={() => rejectPair(open)}><Unlink size={16} aria-hidden="true" /> Não é transferência</button>
                )}
                <button className="rev-secondary" onClick={() => ignore(open)}>Ignorar</button>
              </div>
            )}
          </div>
        </BottomSheet>
      )}
    </div>
  )
}
