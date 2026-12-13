'use client'
import { useRef, useState } from 'react'
import { Plus } from 'lucide-react'

export interface FabMenuItem {
  label: string
  onSelect: () => void
}

interface Props {
  label: string
  onPress: () => void
  menuItems: FabMenuItem[]
}

const LONG_PRESS_MS = 500
const MOVE_CANCEL_PX = 10

// Botão + a flutuar no canto inferior direito (mobile — escondido ≥1024px, ver
// globals.css). position: fixed no próprio botão, sem contentor à volta. Um toque
// normal dispara a ação contextual do ecrã atual (onPress); premir e manter
// abre um menu pequeno com atalhos para as outras ações (ver QUICK_MENU em
// src/lib/contextualAdd.ts), para dar uma despesa a partir de qualquer página.
export default function Fab({ label, onPress, menuItems }: Props) {
  const [menuOpen, setMenuOpen] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const startPos = useRef<{ x: number; y: number } | null>(null)
  const longPressFired = useRef(false)

  function clearTimer() {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null }
  }

  function handlePointerDown(e: React.PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    startPos.current = { x: e.clientX, y: e.clientY }
    longPressFired.current = false
    clearTimer()
    timerRef.current = setTimeout(() => {
      longPressFired.current = true
      setMenuOpen(true)
    }, LONG_PRESS_MS)
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (!startPos.current) return
    const dx = e.clientX - startPos.current.x
    const dy = e.clientY - startPos.current.y
    if (Math.hypot(dx, dy) > MOVE_CANCEL_PX) clearTimer()
  }

  function handlePointerUp() {
    clearTimer()
    if (!longPressFired.current) onPress()
  }

  function selectItem(item: FabMenuItem) {
    setMenuOpen(false)
    item.onSelect()
  }

  return (
    <>
      {menuOpen && menuItems.length > 0 && (
        <>
          <div className="fab-menu-backdrop" onClick={() => setMenuOpen(false)} />
          <div className="fab-menu" role="menu">
            {menuItems.map((item, i) => (
              <button key={i} className="fab-menu-item" role="menuitem" onClick={() => selectItem(item)}>
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
      <button
        className="fab ds-scope"
        aria-label={label}
        title={label}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={clearTimer}
        onContextMenu={e => e.preventDefault()}
      >
        <Plus size={24} />
      </button>
    </>
  )
}
