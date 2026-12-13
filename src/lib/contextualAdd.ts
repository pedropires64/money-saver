import { Account, Position } from './types'

export type AddScreen =
  | 'disponivel' | 'patrimonio' | 'investimentos'
  | 'historico' | 'calendario' | 'categorias'
  | 'conta' | 'posicao'

export interface AddContext {
  screen: AddScreen
  account?: Account | null
  position?: Position | null
}

export type AddAction =
  | { kind: 'quick-txn' }
  | { kind: 'quick-txn-preset'; accountId: string }
  | { kind: 'add-account' }
  | { kind: 'add-asset' }
  | { kind: 'add-debt' }
  // Património: pergunta o que adicionar (conta, bem ou dívida)
  | { kind: 'add-patrimonio' }
  | { kind: 'add-position'; accountId?: string }
  | { kind: 'invest'; positionId: string }
  | { kind: 'add-recurring' }

export interface ContextualAdd {
  label: string
  action: AddAction
}

// Único sítio que decide o que o botão "+" faz em cada página/ecrã — tanto o
// botão do topo (desktop) como o FAB e o atalho "N" (mobile/desktop) chamam
// isto em vez de terem lógica própria. ExpenseTracker.tsx despacha a ação
// devolvida; cada página/ecrã expõe o formulário certo (diretamente, ou via
// um "addTrigger" que lhe é passado como prop).
export function getContextualAdd(ctx: AddContext): ContextualAdd {
  switch (ctx.screen) {
    case 'disponivel':
      return { label: 'Nova despesa', action: { kind: 'quick-txn' } }
    case 'historico':
    case 'categorias':
      return { label: 'Nova transação', action: { kind: 'quick-txn' } }
    case 'patrimonio':
      return { label: 'Adicionar', action: { kind: 'add-patrimonio' } }
    case 'investimentos':
      return { label: 'Novo investimento', action: { kind: 'add-position' } }
    case 'calendario':
      return { label: 'Novo pagamento', action: { kind: 'add-recurring' } }
    case 'conta':
      if (ctx.account?.type === 'invest') {
        return { label: 'Nova posição', action: { kind: 'add-position', accountId: ctx.account.id } }
      }
      return { label: 'Novo movimento', action: { kind: 'quick-txn-preset', accountId: ctx.account?.id ?? '' } }
    case 'posicao':
      return { label: 'Investir', action: { kind: 'invest', positionId: ctx.position?.id ?? '' } }
  }
}

// Menu do long-press (mobile) — atalhos para as principais ações de
// adicionar, disponíveis a partir de qualquer página (ex. registar uma
// despesa sem ter de sair de Investimentos).
export const QUICK_MENU: ContextualAdd[] = [
  { label: 'Nova despesa', action: { kind: 'quick-txn' } },
  { label: 'Nova conta', action: { kind: 'add-account' } },
  { label: 'Novo bem', action: { kind: 'add-asset' } },
  { label: 'Nova dívida', action: { kind: 'add-debt' } },
  { label: 'Novo investimento', action: { kind: 'add-position' } },
  { label: 'Novo pagamento recorrente', action: { kind: 'add-recurring' } },
]

function actionKey(a: AddAction): string {
  return a.kind === 'quick-txn-preset' || a.kind === 'add-position' || a.kind === 'invest'
    ? `${a.kind}:${'accountId' in a ? a.accountId : ('positionId' in a ? a.positionId : '')}`
    : a.kind
}

// Esconde do menu a ação igual à do botão principal no ecrã atual (seria redundante).
export function quickMenuExcluding(primary: AddAction): ContextualAdd[] {
  const primaryKey = actionKey(primary)
  return QUICK_MENU.filter(item => actionKey(item.action) !== primaryKey)
}
