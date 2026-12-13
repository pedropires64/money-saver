'use client'
import { useRef, useState } from 'react'
import { Loader2, Plus, X } from 'lucide-react'
import { Account, Currency } from '@/lib/types'
import { ACCOUNT_TYPE_OPTIONS } from '@/lib/accounts'
import { CURRENCIES, CURRENCY_SYMBOL } from '@/lib/constants'
import { signOut } from '@/lib/auth'
import { parseAmount } from '@/lib/money'
import AmountInput from '@/components/AmountInput'

interface Props {
  name?: string
  // Grava tudo (ver completeOnboarding em src/lib/db.ts); se rejeitar, o
  // formulário fica como está para se tentar de novo.
  onComplete: (accounts: Array<Omit<Account, 'id'>>) => Promise<void>
  onSignOut: () => void
}

interface DraftAccount {
  key: number
  name: string
  type: Account['type']
  currency: Currency
  balance: string
  nameTouched: boolean
}

interface FieldErrors { name?: string; balance?: string }

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Saldo de uma conta do rascunho: vazio = 0; null se não for um número.
function draftBalance(raw: string): number | null {
  return raw.trim() === '' ? 0 : parseAmount(raw)
}

function newDraft(key: number, currency: Currency): DraftAccount {
  return { key, name: '', type: 'bank', currency, balance: '', nameTouched: false }
}

// Erros de cada conta, mostrados junto ao campo respetivo. O nome vazio só
// aparece depois de se sair do campo (antes disso, "Começar" já está
// desativado); nome repetido e saldo inválido aparecem logo.
function validateRows(rows: DraftAccount[]): FieldErrors[] {
  const seen = new Set<string>()
  return rows.map(r => {
    const errors: FieldErrors = {}
    const accName = r.name.trim()
    if (!accName) {
      if (r.nameTouched) errors.name = 'Indica o nome da conta.'
    } else {
      const dupKey = `${accName.toLowerCase()}|${r.currency}`
      if (seen.has(dupKey)) errors.name = `Já tens uma conta «${accName}» em ${r.currency}.`
      seen.add(dupKey)
    }
    if (draftBalance(r.balance) === null) errors.balance = 'Indica um valor, por exemplo 1234,56.'
    return errors
  })
}

// Primeiro uso de uma conta nova (sem linha em app_settings): criar as
// primeiras contas com o saldo atual de cada uma. O saldo indicado passa a
// ser o saldo de partida, a contar de hoje — os movimentos a partir daqui
// fazem o resto (ver src/lib/balance.ts).
export default function Welcome({ name, onComplete, onSignOut }: Props) {
  const nextKey = useRef(1)
  const [rows, setRows] = useState<DraftAccount[]>([newDraft(0, 'EUR')])
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const errors = validateRows(rows)
  const canSubmit = !saving
    && rows.every(r => r.name.trim() !== '')
    && errors.every(e => !e.name && !e.balance)

  function update(key: number, patch: Partial<DraftAccount>) {
    setRows(prev => prev.map(r => r.key === key ? { ...r, ...patch } : r))
    setSaveError('')
  }

  function addRow() {
    const last = rows[rows.length - 1]
    setRows(prev => [...prev, newDraft(nextKey.current++, last?.currency ?? 'EUR')])
  }

  function removeRow(key: number) {
    setRows(prev => prev.filter(r => r.key !== key))
    setSaveError('')
  }

  async function handleSubmit() {
    if (!canSubmit) return
    const startDate = todayStr()
    const accounts = rows.map(r => ({
      name: r.name.trim(), type: r.type, currency: r.currency,
      startingBalance: draftBalance(r.balance) ?? 0, startDate,
    }))
    setSaving(true)
    setSaveError('')
    try {
      await onComplete(accounts)
    } catch (err) {
      console.error('Falha no primeiro uso', err)
      setSaveError('Não foi possível guardar. Verifica a ligação e tenta novamente — o que escreveste continua aqui.')
      setSaving(false)
    }
  }

  async function handleSignOut() {
    await signOut()
    onSignOut()
  }

  return (
    <div className="ds-scope ds-glow ds-glow--bleed auth-screen">
      <div className="auth-card">
        <div className="auth-title">{name ? `Olá, ${name}` : 'Bem-vindo'}</div>
        <div className="auth-subtitle">
          Para começar, cria as tuas contas — banco, dinheiro, investimentos — com o <strong>saldo que têm hoje</strong>.
          Podes acrescentar ou alterar contas mais tarde em Património.
        </div>

        {rows.map((r, i) => {
          const e = errors[i]
          const id = (field: string) => `w-${field}-${r.key}`
          return (
            <div className="ds-card auth-form-card" key={r.key}>
              <div className="auth-form-card-head">
                <span>Conta {i + 1}</span>
                {i > 0 && (
                  <button type="button" className="auth-icon-btn" onClick={() => removeRow(r.key)} disabled={saving} aria-label={`Remover conta ${i + 1}`}>
                    <X size={16} />
                  </button>
                )}
              </div>

              <div className="auth-field">
                <label className="auth-field-label" htmlFor={id('name')}>Nome</label>
                <input
                  id={id('name')}
                  className={`auth-input${e.name ? ' error' : ''}`}
                  type="text"
                  autoFocus={i === 0}
                  disabled={saving}
                  placeholder="ex. Revolut"
                  value={r.name}
                  onChange={ev => update(r.key, { name: ev.target.value })}
                  onBlur={() => update(r.key, { nameTouched: true })}
                  aria-invalid={!!e.name}
                  aria-describedby={e.name ? id('name-error') : undefined}
                />
                {e.name && <div className="auth-error" id={id('name-error')} role="alert">{e.name}</div>}
              </div>

              <div className="auth-field-row">
                <div className="auth-field">
                  <label className="auth-field-label" htmlFor={id('type')}>Tipo</label>
                  <select id={id('type')} className="auth-input" disabled={saving} value={r.type} onChange={ev => update(r.key, { type: ev.target.value as Account['type'] })}>
                    {ACCOUNT_TYPE_OPTIONS.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}
                  </select>
                </div>
                <div className="auth-field">
                  <label className="auth-field-label" htmlFor={id('currency')}>Moeda</label>
                  <select id={id('currency')} className="auth-input" disabled={saving} value={r.currency} onChange={ev => update(r.key, { currency: ev.target.value as Currency })}>
                    {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>

              <div className="auth-field">
                <label className="auth-field-label" htmlFor={id('balance')}>Saldo atual</label>
                <div className="auth-input-affix">
                  <span className="auth-affix" aria-hidden="true">{CURRENCY_SYMBOL[r.currency]}</span>
                  <AmountInput
                    id={id('balance')}
                    className={`auth-input amount${e.balance ? ' error' : ''}`}
                    allowNegative
                    disabled={saving}
                    placeholder="0,00"
                    value={r.balance}
                    onChange={v => update(r.key, { balance: v })}
                    aria-invalid={!!e.balance}
                    aria-describedby={e.balance ? id('balance-error') : r.type === 'invest' ? id('balance-hint') : undefined}
                  />
                </div>
                {e.balance && <div className="auth-error" id={id('balance-error')} role="alert">{e.balance}</div>}
                {!e.balance && r.type === 'invest' && (
                  <div className="auth-hint" id={id('balance-hint')}>
                    Numa conta de investimento, o valor passa a vir das posições assim que adicionares a primeira.
                  </div>
                )}
              </div>
            </div>
          )
        })}

        <button type="button" className="ds-btn ds-btn--secondary ds-btn--block auth-secondary-btn" onClick={addRow} disabled={saving}>
          <Plus size={16} aria-hidden="true" /> Outra conta
        </button>

        {saveError && <div className="auth-error" role="alert">{saveError}</div>}

        <button className="ds-btn ds-btn--primary ds-btn--block auth-submit" disabled={!canSubmit} onClick={handleSubmit}>
          {saving ? <Loader2 size={20} className="auth-spin" /> : 'Começar'}
        </button>

        <div className="auth-switch">
          Conta errada?{' '}
          <button type="button" className="auth-inline-link" onClick={handleSignOut} disabled={saving}>Terminar sessão</button>
        </div>
      </div>
    </div>
  )
}
