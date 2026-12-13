// Regras puras da recolha incremental (sem 'server-only', para os testes).

// A recolha incremental pede a partir de 7 dias antes da última data
// conhecida: apanha os movimentos lançados com atraso (a Caixa lança até 4
// dias depois). A identidade (conta, identity_key) evita duplicados.
export const INCREMENTAL_OVERLAP_DAYS = 7
const DAY_MS = 86400000

export function incrementalDateFrom(lastBookingDate: string | null, now: Date): string {
  const from = lastBookingDate
    ? new Date(new Date(lastBookingDate + 'T00:00:00Z').getTime() - INCREMENTAL_OVERLAP_DAYS * DAY_MS)
    : new Date(now.getTime() - 30 * DAY_MS)
  return from.toISOString().slice(0, 10)
}

export interface StoredPendingRow { id: string; identity_key: string; booking_date: string }

// Pendentes guardados que o banco deixou de enviar dentro da janela pedida
// (dateFrom null = histórico completo): foram cancelados ou substituídos por
// outro movimento — saem da caixa. Um pendente que passa a lançado com a
// mesma identidade é atualizado pelo upsert (estado e valor), não apagado.
export function vanishedPending(stored: StoredPendingRow[], fetchedKeys: Set<string>, dateFrom: string | null): string[] {
  return stored
    .filter(r => (dateFrom === null || r.booking_date >= dateFrom) && !fetchedKeys.has(r.identity_key))
    .map(r => r.id)
}
