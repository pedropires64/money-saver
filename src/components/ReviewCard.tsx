'use client'
import { ChevronRight, Inbox, RefreshCw } from 'lucide-react'
import { Currency } from '@/lib/types'
import { toDMY } from '@/lib/currency'
import Money from '@/components/Money'

// "Atualizado às 13:04" (hoje) ou "Atualizado a 10/11 às 20:12".
export function lastSyncLabel(iso: string): string {
  const d = new Date(iso)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const now = new Date()
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  if (sameDay) return `Atualizado às ${hm}`
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `Atualizado a ${toDMY(ymd).slice(0, 5)} às ${hm}`
}

interface Props {
  count: number
  outflow: number
  currency: Currency
  lastSyncedAt: string | null
  canSync: boolean
  syncing: boolean
  onOpen: () => void
  onSync: () => void
}

// Ecrã principal: valor por rever à parte, contador da caixa, "Atualizar"
// e a hora da última sincronização.
export default function ReviewCard({ count, outflow, currency, lastSyncedAt, canSync, syncing, onOpen, onSync }: Props) {
  return (
    <div className="card rev-card">
      <button className="rev-card-open" onClick={onOpen}>
        <span className="rev-card-icon"><Inbox size={20} aria-hidden="true" />{count > 0 && <span className="rev-badge">{count}</span>}</span>
        <span className="rev-card-text">
          {count > 0
            ? <><Money amount={outflow} currency={currency} /> por rever</>
            : 'Nada por rever'}
          <span className="rev-card-meta">{lastSyncedAt ? lastSyncLabel(lastSyncedAt) : 'Caixa de revisão'}</span>
        </span>
        <ChevronRight size={16} className="rev-card-chev" aria-hidden="true" />
      </button>
      {canSync && (
        <button className="bank-btn bank-btn--accent rev-card-sync" onClick={onSync} disabled={syncing} aria-label="Atualizar movimentos do banco">
          <RefreshCw size={16} aria-hidden="true" className={syncing ? 'bank-spin' : undefined} />
          {syncing ? 'A atualizar…' : 'Atualizar'}
        </button>
      )}
    </div>
  )
}
