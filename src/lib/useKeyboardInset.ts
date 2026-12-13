'use client'
import { useEffect } from 'react'

// Só apresentação: altura do teclado no ecrã, em --ds-kb no <html>.
// No iPhone o teclado tapa o fundo do ecrã sem encolher o layout, por isso as
// folhas (fixas em baixo) ficariam por baixo dele. Com --ds-kb, a folha sobe
// para cima do teclado e encolhe, e o botão de guardar fica à vista.
export function useKeyboardInset(active = true) {
  useEffect(() => {
    if (!active) return
    const vv = window.visualViewport
    if (!vv) return
    const root = document.documentElement
    const update = () => {
      const kb = window.innerHeight - vv.height - vv.offsetTop
      // abaixo de 40px é a barra do Safari a mexer, não um teclado
      root.style.setProperty('--ds-kb', kb > 40 ? `${Math.round(kb)}px` : '0px')
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
      root.style.removeProperty('--ds-kb')
    }
  }, [active])
}
