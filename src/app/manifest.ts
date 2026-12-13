import type { MetadataRoute } from 'next'

// Manifest da PWA. Ícones em public/icons/ (símbolo champanhe sobre preto,
// sem transparência). O "maskable" tem fundo preto a toda a área
// e o símbolo dentro do círculo central de 80% (o Android aplica a máscara).
// No iPhone usa-se src/app/apple-icon.png; no browser src/app/icon.svg
// e src/app/favicon.ico.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Money Saver',
    short_name: 'Money Saver',
    description: 'Despesas, contas e património num só sítio.',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#000000',
    theme_color: '#000000',
    lang: 'pt-PT',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
