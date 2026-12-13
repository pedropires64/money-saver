'use client'
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useKeyboardInset } from '@/lib/useKeyboardInset'

interface Props {
  title: string
  onClose: () => void
  children: React.ReactNode
  // Sheets com mais conteúdo (ex. Orçamento mensal, com a grelha de categorias)
  // ficam um pouco mais largas quando centradas como modal no desktop.
  wide?: boolean
}

const DISMISS_THRESHOLD = 80 // px arrastados para fechar

// Shell partilhado por todas as bottom sheets: pega no topo, título centrado,
// ✕ redondo cinzento à direita, deslizar para baixo fecha (com o ✕ sempre
// disponível como alternativa sem gesto — WCAG 2.2 "dragging movements").
// No desktop (≥640px, ver globals.css) deixa de deslizar de baixo e passa a
// modal centrado — Esc e clique fora fecham em qualquer tamanho de ecrã.
export default function BottomSheet({ title, onClose, children, wide }: Props) {
  const [dragY, setDragY] = useState(0)
  const [dragging, setDragging] = useState(false)
  const startY = useRef(0)
  useKeyboardInset()

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  function handlePointerDown(e: React.PointerEvent) {
    startY.current = e.clientY
    setDragging(true)
    ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
  }
  function handlePointerMove(e: React.PointerEvent) {
    if (!dragging) return
    const dy = e.clientY - startY.current
    setDragY(Math.max(0, dy))
  }
  function handlePointerUp() {
    if (!dragging) return
    setDragging(false)
    if (dragY > DISMISS_THRESHOLD) onClose()
    setDragY(0)
  }

  return (
    <div className="sheet-bg" onClick={e => e.target === e.currentTarget && onClose()}>
      <div
        className={`sheet ds-scope${wide ? ' sheet--wide' : ''}`}
        role="dialog" aria-modal="true" aria-label={title}
        style={dragY ? { transform: `translateY(${dragY}px)`, transition: 'none' } : undefined}
      >
        <div
          className="sheet-handle"
          aria-hidden="true"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
        <div className="sheet-top">
          <div className="sheet-title">{title}</div>
          <button className="sheet-close" onClick={onClose} aria-label="fechar"><X size={16} /></button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  )
}
