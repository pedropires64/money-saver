import { createBrowserClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'

// Cliente do browser — guarda a sessão em cookies (é o que o @supabase/ssr
// faz sempre), para as rotas em src/app/api/ conseguirem ler a mesma sessão.
// Só usa a chave pública (publishable/anon): tudo o que ela pode fazer está
// limitado pelo Row Level Security (ver supabase/migrations/).
//
// Criado só na primeira chamada: em modo demo nada chama getSupabase(), por
// isso o cliente nem chega a existir (ver isDemoMode() em src/lib/db.ts).

// Referências literais a process.env.NEXT_PUBLIC_* — é assim que o Next as
// substitui pelo valor no bundle do browser.
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY

let client: SupabaseClient | null = null

export function isSupabaseConfigured(): boolean {
  return !!SUPABASE_URL && !!SUPABASE_KEY
}

export function getSupabase(): SupabaseClient {
  if (!client) {
    if (!SUPABASE_URL || !SUPABASE_KEY) {
      throw new Error('Supabase não configurado: falta NEXT_PUBLIC_SUPABASE_URL ou NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.')
    }
    client = createBrowserClient(SUPABASE_URL, SUPABASE_KEY)
  }
  return client
}
