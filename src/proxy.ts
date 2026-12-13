import type { NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/proxy'

// Next 16: o antigo middleware.ts chama-se agora proxy.ts.
export async function proxy(request: NextRequest) {
  return await updateSession(request)
}

export const config = {
  // Tudo exceto ficheiros estáticos e imagens.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
}
