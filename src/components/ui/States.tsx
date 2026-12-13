import { AlertCircle, Inbox, RefreshCw } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'

// Estados comuns no novo estilo: esqueleto (a carregar), vazio e erro.

export function Skeleton({ width = '100%', height = 14, radius, style }: { width?: number | string; height?: number | string; radius?: number; style?: CSSProperties }) {
  return <span className="ds-skel" aria-hidden="true" style={{ width, height, borderRadius: radius, ...style }} />
}

export function EmptyState({ title, text, icon }: { title: string; text?: string; icon?: ReactNode }) {
  return (
    <div className="ds-state" role="status">
      <span className="ds-state-icon" aria-hidden="true">{icon ?? <Inbox size={20} />}</span>
      <div className="ds-state-title">{title}</div>
      {text && <div className="ds-state-text">{text}</div>}
    </div>
  )
}

export function ErrorState({ title = 'Não foi possível carregar', text, onRetry }: { title?: string; text?: string; onRetry?: () => void }) {
  return (
    <div className="ds-state ds-state--error" role="alert">
      <span className="ds-state-icon" aria-hidden="true"><AlertCircle size={20} /></span>
      <div className="ds-state-title">{title}</div>
      {text && <div className="ds-state-text">{text}</div>}
      {onRetry && (
        <button type="button" className="ds-btn ds-btn--secondary" style={{ marginTop: 8, minHeight: 44 }} onClick={onRetry}>
          <RefreshCw size={16} aria-hidden="true" /> Tentar novamente
        </button>
      )}
    </div>
  )
}

// Lista a carregar: três linhas de esqueleto no lugar das linhas reais.
export function ListLoading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="tbl ds-list-loading" role="status" aria-label="A carregar">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="ds-list-loading-row">
          <Skeleton width={32} height={32} radius={16} />
          <span className="ds-list-loading-text">
            <Skeleton width={`${60 - i * 12}%`} height={12} />
            <Skeleton width="30%" height={10} />
          </span>
          <Skeleton width={64} height={12} />
        </div>
      ))}
    </div>
  )
}
