import type { Metadata, Viewport } from 'next'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import './globals.css'
import './design-system.css'

export const metadata: Metadata = {
  title: 'Money Saver',
  appleWebApp: {
    capable: true,
    // a barra de estado fica transparente por cima do fundo; o conteúdo já
    // desce abaixo dela (safe-area-inset-top em globals.css)
    statusBarStyle: 'black-translucent',
    title: 'Money Saver',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // cor da interface do browser à volta da página = fundo da app
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F6F5F1' },
    { media: '(prefers-color-scheme: dark)', color: '#000000' },
  ],
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>{children}</body>
    </html>
  )
}
