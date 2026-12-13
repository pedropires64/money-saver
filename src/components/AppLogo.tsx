// Logo da Money Saver: o mesmo símbolo dos ícones da app (src/app/icon.svg,
// src/app/apple-icon.png, public/icons/). Dentro da app
// o símbolo usa o token de destaque e o fundo o cartão de nível 1, por isso
// muda sozinho entre o modo escuro (#E3CBA0 sobre quase preto) e o claro
// (#7D6232 sobre branco).
const SYMBOL = 'M252.1 721.3V377.45L476.35 601.7L768.45 309.6M598.25 309.6H768.45V479.8'

export default function AppLogo({ size = 56, withName = true }: { size?: number; withName?: boolean }) {
  return (
    <div className="app-logo">
      <svg width={size} height={size} viewBox="0 0 1024 1024" role="img" aria-label="Money Saver">
        <rect className="app-logo-bg" width="1024" height="1024" />
        <path className="app-logo-mark" d={SYMBOL} fill="none" strokeWidth="56" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {withName && <span className="app-logo-name" aria-hidden="true">Money Saver</span>}
    </div>
  )
}
