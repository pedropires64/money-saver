import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

// Chamado pelo src/proxy.ts em cada pedido: renova o token da sessão quando
// expira e devolve os cookies atualizados ao browser. Não redireciona nada —
// a app é uma única página e quem decide entre login e app é o AuthGate (no
// browser); os dados em si estão protegidos pelo RLS.
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  // Sem Supabase configurado (modo demo) não há sessão para renovar.
  if (!url || !key) return supabaseResponse

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        supabaseResponse = NextResponse.next({ request })
        cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options))
        // Cabeçalhos anti-cache que o @supabase/ssr pede quando escreve
        // cookies de sessão — impedem uma CDN de guardar a resposta.
        Object.entries(headers).forEach(([k, v]) => supabaseResponse.headers.set(k, v))
      },
    },
  })

  // Não meter código entre createServerClient e getClaims(): é esta chamada
  // que valida o token e, se for preciso, o renova.
  await supabase.auth.getClaims()

  return supabaseResponse
}
