import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

// Cliente para rotas do servidor (src/app/api/) — age em nome do utilizador
// da sessão (cookies do pedido), com a mesma chave pública e o mesmo RLS que
// o browser. Serve sobretudo para confirmar quem está a pedir
// (supabase.auth.getClaims()) antes de uma rota fazer alguma coisa.
export async function createClient() {
  const cookieStore = await cookies()

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
          } catch {
            // Chamado fora de uma rota/Server Action (onde os cookies são só
            // de leitura) — ignora-se: o src/proxy.ts já atualiza a sessão.
          }
        },
      },
    },
  )
}
