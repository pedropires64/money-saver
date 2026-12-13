'use client'
import { ChevronRight } from 'lucide-react'
import { Account, AppSettings, RateInfo, Currency } from '@/lib/types'
import { signOut } from '@/lib/auth'
import { canToggleDemoMode } from '@/lib/db'
import Definicoes from '@/components/tabs/Definicoes'
import BottomSheet from '@/components/BottomSheet'
import BankSection from '@/components/BankSection'
import { isSupabaseConfigured } from '@/lib/supabase/client'
import type { OwnAccountRule } from '@/lib/bankRules'

interface Props {
  settings: AppSettings
  rateInfo: RateInfo
  demoMode: boolean
  accs: Account[]
  holderName: string | null
  onSaveHolderName: (name: string | null) => Promise<boolean>
  ownRules: OwnAccountRule[]
  onAddOwnRule: (rule: Omit<OwnAccountRule, 'id'>) => Promise<boolean>
  onDeleteOwnRule: (id: string) => Promise<boolean>
  onSetDisplayCurrency: (c: Currency) => void
  onSetBudgetCurrency: (c: Currency) => void
  onSetManualRate: (rate: number | null) => void
  onSetDemoMode: (v: boolean) => void
  onOpenBudget: () => void
  onClose: () => void
  onSignOut: () => void
}

export default function DefinicoesSheet({
  settings, rateInfo, demoMode, accs, holderName, onSaveHolderName, ownRules, onAddOwnRule, onDeleteOwnRule, onSetDisplayCurrency, onSetBudgetCurrency, onSetManualRate, onSetDemoMode, onOpenBudget, onClose, onSignOut,
}: Props) {
  async function handleSignOut() {
    if (!confirm('Terminar sessão?')) return
    await signOut()
    onSignOut()
  }

  return (
    <BottomSheet title="Definições" onClose={onClose}>
      <div className="ds-scope set-screen">
      <Definicoes
        settings={settings}
        rateInfo={rateInfo}
        onSetDisplayCurrency={onSetDisplayCurrency}
        onSetBudgetCurrency={onSetBudgetCurrency}
        onSetManualRate={onSetManualRate}
      />

      <div className="set-card set-card--open-top">
        <button type="button" className="set-row set-link" onClick={onOpenBudget}>
          <span className="set-row-label">Orçamento por categoria</span>
          <ChevronRight size={16} className="set-chev" aria-hidden="true" />
        </button>
      </div>

      {/* Open Banking: só com dados reais e para utilizadores autorizados (o servidor decide). */}
      {!demoMode && isSupabaseConfigured() && (
        <BankSection
          accs={accs} holderName={holderName} onSaveHolderName={onSaveHolderName}
          ownRules={ownRules} onAddOwnRule={onAddOwnRule} onDeleteOwnRule={onDeleteOwnRule}
        />
      )}

      {/* Escondido com NEXT_PUBLIC_DEMO=0 (produção) — ver canToggleDemoMode em src/lib/db.ts */}
      {canToggleDemoMode() && (
        <>
          <div className="slbl">Dados</div>
          <div className="set-card">
            <label className="set-row set-switch-row">
              <span className="set-row-main">
                <span className="set-row-label">Modo demo</span>
                <span className="set-row-meta">
                  {demoMode
                    ? 'A mostrar dados de demonstração (em memória, nunca enviados para o Supabase). Recarrega a app para aplicar.'
                    : 'A usar os dados reais. Recarrega a app para aplicar.'}
                </span>
              </span>
              <input type="checkbox" role="switch" className="ds-switch" checked={demoMode} onChange={e => onSetDemoMode(e.target.checked)} />
            </label>
          </div>
        </>
      )}

      <div className="set-card set-card--last">
        <button type="button" className="set-row set-link set-link--danger" onClick={handleSignOut}>
          <span className="set-row-label">Terminar sessão</span>
        </button>
      </div>
      </div>
    </BottomSheet>
  )
}
