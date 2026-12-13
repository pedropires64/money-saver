import 'server-only'
import { createClient } from '@supabase/supabase-js'

// Cliente com a secret key (antiga service role) — ignora o Row Level
// Security. Só para escrever os dados partilhados entre utilizadores
// (exchange_rates, market_quotes), a que o browser não tem acesso de escrita.
//
// O `import 'server-only'` faz o build falhar se este ficheiro alguma vez for
// importado por código do browser; e SUPABASE_SECRET_KEY não tem o prefixo
// NEXT_PUBLIC_, por isso o Next nunca a põe no bundle do browser.
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const secretKey = process.env.SUPABASE_SECRET_KEY
  if (!url || !secretKey) {
    throw new Error('Falta NEXT_PUBLIC_SUPABASE_URL ou SUPABASE_SECRET_KEY no servidor.')
  }
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
