import type { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getBankConfig } from '@/lib/bank/config'
import { currentBankUser } from '@/lib/bank/session'
import { LinkError, completeLink } from '@/lib/bank/linking'
import { psuHeadersFrom } from '@/lib/bank/psu'

// Callback do banco (redirect_url registado no Control Panel da Enable
// Banking). Termina a ligação e faz logo a primeira recolha completa — pode
// demorar com muitas contas/histórico longo.
export const maxDuration = 300

function page(title: string, text: string, status = 200): Response {
  const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
  const html = `<!doctype html><html lang="pt-PT"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { color-scheme: light dark; --bg: #F6F5F1; --card: #FFFFFF; --text: #141413; --text-2: #52504B; --border: rgb(0 0 0 / 0.08); --accent: #7D6232; --on-accent: #FFFFFF; }
  @media (prefers-color-scheme: dark) { :root { --bg: #000000; --card: #0E0E10; --text: #F4F1EA; --text-2: #B3AFA6; --border: rgb(255 255 255 / 0.07); --accent: #E3CBA0; --on-accent: #000000; } }
  body { font-family: -apple-system, system-ui, sans-serif; background: var(--bg); color: var(--text); margin: 0; padding: 48px 20px; -webkit-font-smoothing: antialiased; }
  main { max-width: 420px; margin: 0 auto; }
  .logo path { stroke: var(--accent); }
  .logo { display: block; width: 48px; height: 48px; border-radius: 22%; margin: 0 0 24px; background: var(--card); box-shadow: 0 0 0 1px var(--border); }
  h1 { font-size: 20px; font-weight: 600; margin: 0 0 10px; }
  p { font-size: 15px; line-height: 1.5; color: var(--text-2); margin: 0 0 22px; }
  a { display: inline-flex; align-items: center; min-height: 44px; box-sizing: border-box; background: var(--accent); color: var(--on-accent); text-decoration: none; padding: 0 22px; border-radius: 999px; font-weight: 600; }
</style></head><body><main><svg class="logo" viewBox="0 0 1024 1024" role="img" aria-label="Money Saver"><path d="M252.1 721.3V377.45L476.35 601.7L768.45 309.6M598.25 309.6H768.45V479.8" fill="none" stroke-width="56" stroke-linecap="round" stroke-linejoin="round"/></svg><h1>${esc(title)}</h1><p>${esc(text)}</p><a href="/">Voltar à app</a></main></body></html>`
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
}

const ERROR_TEXT: Record<string, string> = {
  UNKNOWN_STATE: 'Este pedido de ligação não foi encontrado para a tua sessão. Volta a ligar o banco a partir das Definições, no Safari.',
  STATE_EXPIRED: 'O pedido de ligação expirou (30 minutos). Volta a ligar o banco a partir das Definições.',
  CONNECTION_NOT_PENDING: 'Este pedido de ligação já não está ativo. Volta a ligar o banco a partir das Definições.',
}

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams
  const code = params.get('code')
  const state = params.get('state')
  const bankError = params.get('error')

  const user = await currentBankUser()
  if (!user) {
    return page('Sessão não iniciada', 'Inicia sessão na app neste browser (Safari) e volta a ligar o banco a partir das Definições.', 401)
  }
  if (!user.allowed) return page('Sem acesso', 'A ligação a bancos não está disponível para esta conta.', 403)
  const cfg = getBankConfig()
  if (!cfg) return page('Não configurado', 'A ligação a bancos ainda não está configurada no servidor.', 503)

  if (bankError || !code || !state) {
    console.warn(`[bank] callback without code (bank_error=${bankError ? 'yes' : 'no'})`)
    return page('Ligação cancelada', 'O banco não concluiu a autorização. Podes tentar de novo a partir das Definições.', 400)
  }

  try {
    const r = await completeLink(createAdminClient(), cfg, user.userId, code, state, psuHeadersFrom(req))
    if (r.repeated) return page('Banco ligado', 'Esta ligação já estava concluída. Podes voltar à app.')
    const text = r.synced === r.accounts
      ? `${r.accounts} conta${r.accounts === 1 ? '' : 's'} ligada${r.accounts === 1 ? '' : 's'} e sincronizada${r.accounts === 1 ? '' : 's'}. Associa cada conta do banco a uma conta da app nas Definições.`
      : `${r.accounts} conta${r.accounts === 1 ? '' : 's'} ligada${r.accounts === 1 ? '' : 's'}; ${r.accounts - r.synced} não sincronizou à primeira (tenta "Atualizar" mais tarde). Associa as contas nas Definições.`
    return page('Banco ligado', text)
  } catch (e) {
    const errCode = e instanceof LinkError ? e.code : 'INTERNAL'
    console.warn(`[bank] callback code=${errCode}`)
    return page('Não foi possível ligar', ERROR_TEXT[errCode] ?? `O banco devolveu um erro (${errCode}). Tenta de novo a partir das Definições.`, 400)
  }
}
