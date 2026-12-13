'use client'
import { useState } from 'react'
import { EmptyState } from '@/components/ui/States'
import { ArrowRight, Check, Undo2 } from 'lucide-react'
import { toDMY } from '@/lib/currency'
import { Correction, CorrectionKind } from '@/lib/corrections'
import type { CorrectionRecord } from '@/lib/db'
import Money from '@/components/Money'

// Correção de movimentos já decididos: lista o que as regras novas fariam de
// outra forma e só muda alguma coisa quando confirmas. Cada correção pode ser
// desfeita.

interface Props {
  corrections: Correction[]
  history: CorrectionRecord[]
  busy: boolean
  onApply: (items: Correction[]) => void
  onUndo: (id: string) => void
}

const KIND_LABEL: Record<CorrectionKind, string> = {
  topup: 'Carregamento',
  rule: 'Conta própria',
  false_transfer: 'Transferência falsa',
}

function when(iso: string): string {
  return toDMY(iso.slice(0, 10))
}

export default function Correcao({ corrections, history, busy, onApply, onUndo }: Props) {
  const [showUndone, setShowUndone] = useState(false)
  const done = history.filter(h => !h.undoneAt)
  const undone = history.filter(h => h.undoneAt)

  function applyOne(c: Correction) {
    if (!confirm(`Converter «${c.title}»?\n\n${c.after}.`)) return
    onApply([c])
  }

  function applyAll() {
    const n = corrections.length
    if (!confirm(`Converter ${n} movimento${n === 1 ? '' : 's'}? Cada correção pode ser desfeita depois.`)) return
    onApply(corrections)
  }

  function undo(h: CorrectionRecord) {
    if (!confirm(`Desfazer «${h.title}»? Volta tudo a como estava antes da correção.`)) return
    onUndo(h.id)
  }

  return (
    <div className="ds-scope rev-screen corr-screen">
      <div className="card rev-summary">
        <div className="rev-summary-main">
          <div className="cl">Por corrigir</div>
          <div className="cv">{corrections.length}</div>
          <div className="rev-summary-meta">Movimentos já decididos que as regras novas tratam de outra forma</div>
        </div>
        {corrections.length > 1 && (
          <div className="rev-summary-actions">
            <button className="bank-btn bank-btn--accent" disabled={busy} onClick={applyAll}>
              <Check size={16} aria-hidden="true" /> Converter todas
            </button>
          </div>
        )}
      </div>

      {corrections.length === 0 ? (
        <div className="tbl"><EmptyState title="Nada por corrigir" text="Os movimentos já decididos estão de acordo com as regras atuais." /></div>
      ) : (
        <div className="tbl">
          {corrections.map(c => (
            <div key={c.key} className="corr-row">
              <div className="corr-head">
                <div className="corr-title">
                  <div className="tn">{c.title}</div>
                  <div className="tc">{KIND_LABEL[c.kind]} · {toDMY(c.date)}</div>
                </div>
                <div className="ta"><Money amount={c.amount} currency={c.currency} /></div>
              </div>
              <div className="corr-lbl">Agora</div>
              <ul className="corr-list">
                {c.before.map((line, i) => <li key={i}>{line}</li>)}
              </ul>
              <div className="corr-lbl"><ArrowRight size={16} aria-hidden="true" /> Passa a</div>
              <div className="corr-after">{c.after}</div>
              <div className="corr-actions">
                <button className="bank-btn bank-btn--accent" disabled={busy} onClick={() => applyOne(c)}>
                  <Check size={16} aria-hidden="true" /> Converter
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {done.length > 0 && (
        <>
          <div className="slbl">Correções feitas</div>
          <div className="tbl">
            {done.map(h => (
              <div key={h.id} className="tr rev-tr rev-tr--ignored">
                <div className="rev-open">
                  <div className="rev-main">
                    <div className="tn">{h.title}</div>
                    <div className="tc">{KIND_LABEL[h.kind]} · corrigido a {when(h.createdAt)}</div>
                  </div>
                </div>
                <button className="bank-btn" disabled={busy} onClick={() => undo(h)} aria-label={`desfazer ${h.title}`}>
                  <Undo2 size={16} aria-hidden="true" /> Desfazer
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      {undone.length > 0 && (
        <button className="sheet-link" onClick={() => setShowUndone(v => !v)}>
          Desfeitas ({undone.length})
        </button>
      )}
      {showUndone && (
        <div className="tbl">
          {undone.map(h => (
            <div key={h.id} className="tr rev-tr rev-tr--ignored">
              <div className="rev-open">
                <div className="rev-main">
                  <div className="tn">{h.title}</div>
                  <div className="tc">Desfeita a {when(h.undoneAt!)}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
