'use client'
import { ChevronLeft } from 'lucide-react'

interface Props {
  title: string
  onBack: () => void
}

// Cabeçalho mínimo (voltar + título) dos ecrãs de detalhe abertos por cima
// de uma página, como a caixa de revisão e a correção de movimentos.
export default function BackHeader({ title, onBack }: Props) {
  return (
    <div className="screen-top">
      <button className="screen-back" onClick={onBack} aria-label="voltar"><ChevronLeft size={20} /></button>
      <div className="screen-title">{title}</div>
    </div>
  )
}
