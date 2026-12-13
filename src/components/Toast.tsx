'use client'
import { X } from 'lucide-react'

export interface ToastItem {
  id: number
  message: string
  // Ex. "Tentar novamente" — reenvia exatamente o mesmo conteúdo que falhou.
  action?: { label: string; run: () => void }
}

interface Props {
  items: ToastItem[]
  onDismiss: (id: number) => void
}

// Avisos de erro de gravação (ver ExpenseTracker). Não desaparecem sozinhos:
// um aviso destes quer dizer que algo escrito NÃO ficou guardado, por isso
// fica visível até o utilizador tentar de novo ou o fechar.
export default function Toasts({ items, onDismiss }: Props) {
  if (items.length === 0) return null
  return (
    <div className="toast-stack" role="alert" aria-live="assertive">
      {items.map(t => (
        <div className="toast" key={t.id}>
          <span className="toast-msg">{t.message}</span>
          {t.action && (
            <button className="toast-action" onClick={() => { onDismiss(t.id); t.action!.run() }}>
              {t.action.label}
            </button>
          )}
          <button className="toast-close" onClick={() => onDismiss(t.id)} aria-label="Fechar aviso">
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  )
}
