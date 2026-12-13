import Link from 'next/link'
import AppLogo from '@/components/AppLogo'

// Páginas públicas (sem login): /privacidade e /termos. Ficam fora do
// AuthGate (que só existe em src/app/page.tsx) e o src/proxy.ts só renova a
// sessão, nunca redireciona — por isso abrem sem sessão.
export default function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="legal">
      <AppLogo size={40} />
      <h1 className="legal-title">{title}</h1>
      <div className="legal-updated">Atualizado a {updated}</div>
      <div className="card legal-body">{children}</div>
      <nav className="legal-nav">
        <Link href="/privacidade">Privacidade</Link>
        <Link href="/termos">Termos</Link>
      </nav>
    </main>
  )
}
