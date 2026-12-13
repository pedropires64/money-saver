'use client'
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeftRight, Landmark, Plus, RefreshCw, Trash2, TriangleAlert } from 'lucide-react'
import { Account, Currency } from '@/lib/types'
import { sortAccountsForPicker } from '@/lib/accounts'
import { toDMY } from '@/lib/currency'
import Money from '@/components/Money'
import { EmptyState } from '@/components/ui/States'
import type { OwnAccountRule } from '@/lib/bankRules'

// Definições → Bancos (Open Banking, Enable Banking). Só aparece para os
// utilizadores autorizados no servidor (BANK_SYNC_USER_IDS) e fora do modo
// demo. A ligação tem de ser feita no Safari com sessão iniciada: a app
// instalada no ecrã principal não partilha a sessão com o Safari, para onde
// o banco devolve no fim.

interface BankConnection {
  id: string
  aspspName: string
  country: string
  status: 'active' | 'expired' | 'revoked' | 'error'
  validUntil: string | null
  lastErrorCode: string | null
}

interface BankAccount {
  id: string
  connectionId: string | null
  name: string
  ibanLast4: string | null
  currency: string | null
  accountId: string | null
  balance: number | null
  balanceCurrency: string | null
  lastSyncedAt: string | null
  lastErrorCode: string | null
  txnCount: number
}

interface Status {
  allowed: boolean
  configured?: boolean
  connections?: BankConnection[]
  accounts?: BankAccount[]
}

const COUNTRIES: Array<{ v: string; label: string }> = [
  { v: 'PT', label: 'Portugal' },
  { v: 'LT', label: 'Lituânia (Revolut)' },
  { v: 'ES', label: 'Espanha' },
  { v: 'FR', label: 'França' },
  { v: 'DE', label: 'Alemanha' },
]

const WARN_DAYS = 14

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true
}

// "Conta ··2916 · EUR": os últimos dígitos do IBAN uma só vez (nomes antigos
// já guardados como "Conta …2916" perdem o sufixo repetido).
function accountDisplayName(a: BankAccount): string {
  let name = a.name
  if (a.ibanLast4) name = name.replace(new RegExp(`\\s*(…|\\.{3}|··)\\s*${a.ibanLast4}$`), '')
  return `${name}${a.ibanLast4 ? ` ··${a.ibanLast4}` : ''}${a.currency ? ` · ${a.currency}` : ''}`
}

function daysUntil(iso: string): number {
  return Math.floor((new Date(iso).getTime() - Date.now()) / 86400000)
}

const STATUS_LABEL: Record<BankConnection['status'], string> = {
  active: 'Ativa',
  expired: 'Consentimento expirado',
  revoked: 'Consentimento terminado',
  error: 'A ligação falhou',
}

interface Props {
  accs: Account[]
  holderName: string | null
  onSaveHolderName: (name: string | null) => Promise<boolean>
  ownRules: OwnAccountRule[]
  onAddOwnRule: (rule: Omit<OwnAccountRule, 'id'>) => Promise<boolean>
  onDeleteOwnRule: (id: string) => Promise<boolean>
}

// Várias formas do nome, uma por linha: linhas aparadas, sem vazias nem repetidas.
function cleanHolderLines(v: string): string {
  return [...new Set(v.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean))].join('\n')
}

export default function BankSection({ accs, holderName, onSaveHolderName, ownRules, onAddOwnRule, onDeleteOwnRule }: Props) {
  const [status, setStatus] = useState<Status | null>(null)
  const [standalone, setStandalone] = useState(false)
  const [adding, setAdding] = useState(false)
  const [country, setCountry] = useState('PT')
  const [banks, setBanks] = useState<Array<{ name: string; country: string }> | null>(null)
  const [bankName, setBankName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [syncMsg, setSyncMsg] = useState('')
  const [holderDraft, setHolderDraft] = useState(holderName ?? '')
  const [holderMsg, setHolderMsg] = useState('')

  useEffect(() => { setHolderDraft(holderName ?? '') }, [holderName])

  const [rulePattern, setRulePattern] = useState('')
  const [ruleAccountId, setRuleAccountId] = useState('')
  const [ruleBankAccountId, setRuleBankAccountId] = useState('')
  const [ruleMsg, setRuleMsg] = useState('')
  const [ruleBusy, setRuleBusy] = useState(false)

  async function saveHolder() {
    const v = cleanHolderLines(holderDraft)
    setHolderDraft(v)
    if (v === (holderName ?? '')) return
    setHolderMsg('')
    const ok = await onSaveHolderName(v || null)
    setHolderMsg(ok ? 'Guardado.' : 'Não foi possível guardar.')
  }

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/bank/status', { cache: 'no-store' })
      setStatus(res.ok ? await res.json() as Status : { allowed: false })
    } catch {
      setStatus({ allowed: false })
    }
  }, [])

  useEffect(() => {
    setStandalone(isStandalone())
    load()
  }, [load])

  useEffect(() => {
    if (!adding) return
    let cancelled = false
    setBanks(null)
    setBankName('')
    fetch(`/api/bank/aspsps?country=${country}`, { cache: 'no-store' })
      .then(r => r.ok ? r.json() : { banks: [] })
      .then((d: { banks?: Array<{ name: string; country: string }> }) => { if (!cancelled) setBanks(d.banks ?? []) })
      .catch(() => { if (!cancelled) setBanks([]) })
    return () => { cancelled = true }
  }, [adding, country])

  async function connect(aspspName: string, aspspCountry: string) {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/bank/connect', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aspspName, country: aspspCountry }),
      })
      const d = await res.json().catch(() => ({})) as { url?: string; error?: string }
      if (!res.ok || !d.url) { setError(`Não foi possível iniciar a ligação (${d.error ?? res.status}).`); return }
      window.location.href = d.url
    } finally {
      setBusy(false)
    }
  }

  // "Atualizar": recolhe já todas as contas ligadas (com os cabeçalhos PSU,
  // não conta para o limite diário do banco).
  async function syncNow() {
    setSyncing(true)
    setSyncMsg('')
    setError('')
    try {
      const res = await fetch('/api/bank/sync', { method: 'POST' })
      const s = await res.json().catch(() => null) as { synced: number; failed: number; skipped: number; created: number; errorCodes: string[] } | null
      if (!res.ok || !s) { setError(`Não foi possível atualizar (${res.status}).`); return }
      const parts = [s.created === 0 ? 'Sem movimentos novos' : `${s.created} movimento${s.created === 1 ? '' : 's'} novo${s.created === 1 ? '' : 's'}`]
      if (s.skipped > 0) parts.push(`${s.skipped} conta${s.skipped === 1 ? '' : 's'} atualizada${s.skipped === 1 ? '' : 's'} há menos de 1 minuto`)
      if (s.failed > 0) parts.push(`${s.failed} com erro (${s.errorCodes.join(', ')})`)
      setSyncMsg(parts.join(' · '))
      await load()
    } catch {
      setError('Não foi possível atualizar (sem ligação).')
    } finally {
      setSyncing(false)
    }
  }

  async function remove(c: BankConnection) {
    if (!confirm(`Remover a ligação a ${c.aspspName}? As transações já recolhidas ficam guardadas.`)) return
    setBusy(true)
    try {
      await fetch(`/api/bank/connections/${c.id}`, { method: 'DELETE' })
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function mapAccount(bankAccountId: string, accountId: string | null) {
    setStatus(s => s && { ...s, accounts: s.accounts?.map(a => a.id === bankAccountId ? { ...a, accountId } : a) })
    const res = await fetch(`/api/bank/accounts/${bankAccountId}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId }),
    })
    if (!res.ok) { setError('Não foi possível guardar a associação.'); await load() }
  }

  if (!status || !status.allowed) return null

  const connections = status.connections ?? []
  const accounts = status.accounts ?? []
  const orphanAccounts = accounts.filter(a => !a.connectionId || !connections.some(c => c.id === a.connectionId))
  // Contas da app que nenhuma conta do banco alimenta (destino das regras).
  const linkedIds = new Set(accounts.map(a => a.accountId).filter(Boolean))
  const manualAccounts = accs.filter(a => !linkedIds.has(a.id))

  // Âmbito da regra. Sem a lista das contas do banco (ex. servidor sem as
  // variáveis do banco) não dá para dizer qual é — nem que foi removida.
  const bankAccountsLoaded = status.configured !== false
  function ruleScopeLabel(r: OwnAccountRule): string {
    if (!r.bankAccountId) return 'Em todas as contas do banco'
    const b = accounts.find(x => x.id === r.bankAccountId)
    if (b) return `Só em ${accountDisplayName(b)}`
    return bankAccountsLoaded ? 'Só numa conta do banco removida' : 'Só numa conta do banco'
  }

  async function createRule() {
    const pattern = rulePattern.replace(/\s+/g, ' ').trim()
    if (pattern.length < 3 || !ruleAccountId) return
    setRuleBusy(true)
    setRuleMsg('')
    const ok = await onAddOwnRule({ pattern, accountId: ruleAccountId, bankAccountId: ruleBankAccountId || null })
    setRuleBusy(false)
    if (ok) { setRulePattern(''); setRuleAccountId(''); setRuleBankAccountId('') }
    setRuleMsg(ok ? 'Regra criada — os movimentos por rever já a seguem.' : 'Não foi possível criar a regra.')
  }

  async function removeRule(r: OwnAccountRule) {
    if (!confirm(`Apagar a regra «${r.pattern}»? Os movimentos já aceites não mudam.`)) return
    setRuleBusy(true)
    const ok = await onDeleteOwnRule(r.id)
    setRuleBusy(false)
    setRuleMsg(ok ? '' : 'Não foi possível apagar a regra.')
  }

  function renderAccount(a: BankAccount) {
    const options = sortAccountsForPicker(accs, (a.currency === 'CHF' ? 'CHF' : 'EUR') as Currency)
    return (
      <div key={a.id} className="bank-acc">
        <div className="bank-acc-head">
          <div className="bank-acc-name">{accountDisplayName(a)}</div>
          {a.balance !== null && a.balanceCurrency && (a.balanceCurrency === 'EUR' || a.balanceCurrency === 'CHF') && (
            <div className="bank-acc-bal"><Money amount={a.balance} currency={a.balanceCurrency} /></div>
          )}
        </div>
        <div className="bank-acc-meta">
          {a.txnCount} movimento{a.txnCount === 1 ? '' : 's'} guardado{a.txnCount === 1 ? '' : 's'}
          {a.lastSyncedAt && ` · sincronizada a ${toDMY(a.lastSyncedAt.slice(0, 10))}`}
          {a.lastErrorCode && <span className="bank-err"> · erro {a.lastErrorCode}</span>}
        </div>
        <select className="bi bank-map" value={a.accountId ?? ''} onChange={e => mapAccount(a.id, e.target.value || null)}>
          <option value="">Por associar</option>
          {options.map(o => <option key={o.id} value={o.id}>{o.name} ({o.currency})</option>)}
        </select>
      </div>
    )
  }

  // Ligar um banco. Sem nenhuma ligação ainda (primeiro banco), aparece no
  // topo da secção como estado vazio com o botão principal; depois, no fim.
  const addBlock = adding ? (
    <div className="card bank-conn">
      <div className="bank-form">
        <label className="bl" htmlFor="bank-country">País do banco</label>
        <select id="bank-country" className="bi" value={country} onChange={e => setCountry(e.target.value)}>
          {COUNTRIES.map(c => <option key={c.v} value={c.v}>{c.label}</option>)}
        </select>
        <label className="bl" htmlFor="bank-name">Banco</label>
        <select id="bank-name" className="bi" value={bankName} disabled={!banks} onChange={e => setBankName(e.target.value)}>
          <option value="">{banks ? (banks.length ? 'Escolhe o banco' : 'Sem bancos disponíveis') : 'A carregar…'}</option>
          {(banks ?? []).map(b => <option key={b.name} value={b.name}>{b.name}</option>)}
        </select>
      </div>
      <div className="bank-conn-actions">
        <button className="bank-btn bank-btn--accent" disabled={!bankName || busy || standalone} onClick={() => connect(bankName, country)}>
          Continuar no banco
        </button>
        <button className="bank-btn" onClick={() => setAdding(false)}>Cancelar</button>
      </div>
    </div>
  ) : connections.length === 0 ? (
    <div className="card bank-conn bank-first">
      <EmptyState
        icon={<Landmark size={20} aria-hidden="true" />}
        title="Ainda sem bancos ligados"
        text="Liga o teu banco e os movimentos entram sozinhos na caixa de revisão, três vezes por dia. Só leitura: a app nunca faz pagamentos."
      />
      <button className="bank-btn bank-btn--accent bank-first-btn" onClick={() => { setAdding(true); setError('') }} disabled={standalone}>
        <Landmark size={16} aria-hidden="true" /> Ligar o primeiro banco
      </button>
    </div>
  ) : (
    <button className="sheet-link" onClick={() => { setAdding(true); setError('') }} disabled={standalone}>
      Ligar um banco
      <Landmark size={16} />
    </button>
  )

  return (
    <>
      <div className="bank-head">
        <div className="slbl">Bancos</div>
        {connections.some(c => c.status === 'active') && (
          <button className="bank-btn bank-btn--accent" onClick={syncNow} disabled={syncing}>
            <RefreshCw size={16} aria-hidden="true" className={syncing ? 'bank-spin' : undefined} />
            {syncing ? 'A atualizar…' : 'Atualizar'}
          </button>
        )}
      </div>
      {syncMsg && <div className="bank-note">{syncMsg}</div>}

      {status.configured === false && (
        <div className="bank-note">A ligação a bancos ainda não está configurada no servidor (variáveis de ambiente).</div>
      )}

      {connections.length === 0 && addBlock}

      {connections.map(c => {
        const days = c.validUntil ? daysUntil(c.validUntil) : null
        const ended = c.status !== 'active'
        const warn = ended || (days !== null && days <= WARN_DAYS)
        const own = accounts.filter(a => a.connectionId === c.id)
        return (
          <div key={c.id} className="card bank-conn">
            <div className="bank-conn-head">
              <Landmark size={16} aria-hidden="true" />
              <div className="bank-conn-name">{c.aspspName}</div>
              <div className={`bank-conn-status${ended ? ' bank-err' : ''}`}>{STATUS_LABEL[c.status]}</div>
            </div>
            {c.validUntil && c.status === 'active' && (
              <div className={`bank-conn-exp${warn ? ' bank-warn' : ''}`}>
                {warn && <TriangleAlert size={16} className="inline-icon" aria-hidden="true" />}
                Consentimento válido até {toDMY(c.validUntil.slice(0, 10))}
                {days !== null && days <= WARN_DAYS && ` (${days <= 0 ? 'expira hoje' : `faltam ${days} dia${days === 1 ? '' : 's'}`})`}
              </div>
            )}
            {c.lastErrorCode && <div className="bank-conn-exp bank-err">Último erro: {c.lastErrorCode}</div>}
            {own.map(renderAccount)}
            <div className="bank-conn-actions">
              <button className="bank-btn bank-btn--accent" disabled={busy || standalone} onClick={() => connect(c.aspspName, c.country)}>
                <RefreshCw size={16} aria-hidden="true" /> Renovar
              </button>
              <button className="bank-btn bank-btn--danger" disabled={busy} onClick={() => remove(c)}>Remover</button>
            </div>
          </div>
        )
      })}

      {orphanAccounts.length > 0 && (
        <div className="card bank-conn">
          <div className="bank-conn-head"><div className="bank-conn-name">Contas sem ligação</div></div>
          {orphanAccounts.map(renderAccount)}
        </div>
      )}

      <div className="card bank-conn">
        <div className="bank-form">
          <label className="bl" htmlFor="bank-holder">Nome do titular</label>
          <textarea
            id="bank-holder" className="bi bank-holder" rows={3} autoComplete="name" maxLength={1000}
            value={holderDraft} onChange={e => setHolderDraft(e.target.value)} onBlur={saveHolder}
          />
        </div>
        <div className="bank-acc-meta">
          Como aparece nos bancos, uma forma por linha (ex. o nome completo e a forma abreviada que a Caixa usa). Maiúsculas, acentos e espaços a mais não contam. Uma transferência entre duas contas tuas só é juntada sozinha quando uma destas formas aparece num dos lados; sem ela fica como «Possível transferência».
          {holderMsg && ` ${holderMsg}`}
        </div>
      </div>

      <div className="card bank-conn">
        <div className="bank-conn-head">
          <ArrowLeftRight size={16} aria-hidden="true" />
          <div className="bank-conn-name">Contas próprias não ligadas</div>
        </div>
        <div className="bank-acc-meta">
          Para contas que o banco não envia (ex. fundos flexíveis, Robo): um movimento cuja contraparte ou descrição contém o texto passa a transferência de/para a conta da app, e o saldo das duas contas muda.
        </div>
        {ownRules.map(r => (
          <div key={r.id} className="own-rule">
            <div className="own-rule-text">
              <div>«{r.pattern}» → {accs.find(a => a.id === r.accountId)?.name ?? 'Conta apagada'}</div>
              <div className="own-rule-meta">
                {ruleScopeLabel(r)}
              </div>
            </div>
            <button className="bank-btn bank-btn--danger" disabled={ruleBusy} onClick={() => removeRule(r)} aria-label={`apagar a regra ${r.pattern}`}>
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        ))}
        <div className="bank-form">
          <label className="bl" htmlFor="rule-pattern">Contraparte ou descrição contém</label>
          <input id="rule-pattern" className="bi" type="text" maxLength={120} value={rulePattern} onChange={e => setRulePattern(e.target.value)} />
          <label className="bl" htmlFor="rule-account">Transferência de/para</label>
          <select id="rule-account" className="bi" value={ruleAccountId} onChange={e => setRuleAccountId(e.target.value)}>
            <option value="">Escolhe a conta</option>
            {manualAccounts.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
          </select>
          <label className="bl" htmlFor="rule-bank">Nos movimentos de</label>
          <select id="rule-bank" className="bi" value={ruleBankAccountId} onChange={e => setRuleBankAccountId(e.target.value)}>
            <option value="">Todas as contas do banco</option>
            {accounts.filter(a => a.accountId).map(a => <option key={a.id} value={a.id}>{accountDisplayName(a)}</option>)}
          </select>
        </div>
        <div className="bank-conn-actions">
          <button className="bank-btn bank-btn--accent" disabled={ruleBusy || rulePattern.trim().length < 3 || !ruleAccountId} onClick={createRule}>
            <Plus size={16} aria-hidden="true" /> Criar regra
          </button>
        </div>
        {ruleMsg && <div className="bank-acc-meta">{ruleMsg}</div>}
      </div>

      {standalone && (
        <div className="bank-note">
          Para ligar ou renovar um banco, abre a app no Safari e inicia sessão lá: no fim o banco volta para o Safari, e a app instalada não partilha a sessão com ele.
        </div>
      )}

      {connections.length > 0 && addBlock}

      {error && <div className="acc-err" style={{ marginBottom: '1rem' }}>{error}</div>}
    </>
  )
}
