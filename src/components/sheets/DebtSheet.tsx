'use client'
import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Account, Asset, Currency, Debt, DebtType, RecurringPayment } from '@/lib/types'
import { DEBT_TYPE_OPTIONS, DebtStatus } from '@/lib/assets'
import { sortAccountsForPicker } from '@/lib/accounts'
import BottomSheet from '@/components/BottomSheet'
import Money from '@/components/Money'
import AmountInput from '@/components/AmountInput'
import { DECIMALS, formatAmountInput, parseAmount } from '@/lib/money'

// Pagamento recorrente a criar para a prestação (só quando pedido).
export interface DebtRecurringRequest {
  day: number
  accountId: string | null
}

interface Props {
  // null = nova dívida
  debt: Debt | null
  status: DebtStatus | null          // valor em dívida calculado (só ao editar)
  linkedRecurring: RecurringPayment[] // pagamentos recorrentes ligados a esta dívida
  assets: Asset[]
  accs: Account[]
  onClose: () => void
  // Devolvem true quando a gravação passou — só então a sheet fecha.
  onCreate: (d: Omit<Debt, 'id'>, recurring: DebtRecurringRequest | null) => Promise<boolean>
  onUpdate: (id: string, patch: Partial<Omit<Debt, 'id'>>, recurring: DebtRecurringRequest | null) => Promise<boolean>
  // alsoDeleteRecurring: apagar também o pagamento recorrente da prestação
  onDelete: (id: string, alsoDeleteRecurring: boolean) => Promise<boolean>
}

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function toDMY(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

export default function DebtSheet({ debt, status, linkedRecurring, assets, accs, onClose, onCreate, onUpdate, onDelete }: Props) {
  const [name, setName] = useState(debt?.name ?? '')
  const [type, setType] = useState<DebtType>(debt?.type ?? 'mortgage')
  const [currency, setCurrency] = useState<Currency>(debt?.currency ?? 'EUR')
  // Ao editar, mostra o valor em dívida calculado de hoje — mudá-lo define
  // um novo ponto de partida (ver handleSave).
  const [owed, setOwed] = useState(debt && status ? formatAmountInput(status.balance) : '')
  const [monthly, setMonthly] = useState(debt?.monthlyPayment != null ? formatAmountInput(debt.monthlyPayment) : '')
  const [rate, setRate] = useState(debt?.annualRate != null ? formatAmountInput(debt.annualRate, DECIMALS.rate) : '')
  const [assetId, setAssetId] = useState(debt?.assetId ?? '')
  const [createRecurring, setCreateRecurring] = useState(false)
  const [recDay, setRecDay] = useState('1')
  const [recAccountId, setRecAccountId] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const hasRecurring = linkedRecurring.length > 0
  const monthlyValue = monthly.trim() === '' ? null : parseAmount(monthly)
  const recAccounts = sortAccountsForPicker(accs, currency).filter(a => a.type !== 'invest')

  async function handleSave() {
    const n = name.trim()
    if (!n) { setError('Indica um nome'); return }
    const o = parseAmount(owed)
    if (o === null || o < 0) { setError('Indica o valor em dívida'); return }
    if (monthly.trim() !== '' && (monthlyValue === null || monthlyValue <= 0)) { setError('A prestação tem de ser maior que zero'); return }
    const r = rate.trim() === '' ? null : parseAmount(rate)
    if (rate.trim() !== '' && (r === null || r < 0 || r >= 100)) { setError('A TAN tem de estar entre 0 e 100 %'); return }

    let recurring: DebtRecurringRequest | null = null
    if (createRecurring && !hasRecurring) {
      if (monthlyValue === null) { setError('Indica a prestação mensal para criar o pagamento recorrente'); return }
      const day = parseInt(recDay, 10)
      if (!Number.isInteger(day) || day < 1 || day > 31) { setError('O dia tem de estar entre 1 e 31'); return }
      recurring = { day, accountId: recAccountId || null }
    }

    const fields = { name: n, type, currency, monthlyPayment: monthlyValue, annualRate: r, assetId: assetId || null }
    setSaving(true)
    let ok: boolean
    if (debt) {
      // Valor em dívida mudado à mão → novo ponto de partida, com a data de
      // hoje (as prestações já pagas ficam para trás, não voltam a abater).
      const owedChanged = !status || Math.abs(o - status.balance) >= 0.005
      ok = await onUpdate(debt.id, owedChanged ? { ...fields, startingAmount: o, startDate: todayStr() } : fields, recurring)
    } else {
      ok = await onCreate({ ...fields, startingAmount: o, startDate: todayStr() }, recurring)
    }
    setSaving(false)
    if (ok) onClose()
  }

  async function handleDelete(alsoDeleteRecurring: boolean) {
    if (!debt) return
    setSaving(true)
    const ok = await onDelete(debt.id, alsoDeleteRecurring)
    setSaving(false)
    if (ok) onClose()
  }

  return (
    <BottomSheet title={debt ? debt.name : 'Nova dívida'} onClose={onClose}>
      {debt && status && (
        <div className="debt-summary">
          <div>
            <div className="cl">Em dívida hoje</div>
            <div className="cv neg"><Money amount={status.balance} currency={debt.currency} /></div>
          </div>
          <div className="debt-summary-meta">
            Desde {toDMY(debt.startDate)}: {status.paymentsCount} prestaç{status.paymentsCount === 1 ? 'ão' : 'ões'} paga{status.paymentsCount === 1 ? '' : 's'},
            {' '}<Money amount={status.principalPaid} currency={debt.currency} /> de capital
            {debt.annualRate ? <> e <Money amount={status.interestPaid} currency={debt.currency} /> de juros</> : null}.
          </div>
        </div>
      )}

      <div className="acc-add-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="debt-name">Nome</label>
          <input id="debt-name" type="text" autoFocus={!debt} value={name} placeholder="ex. Crédito habitação"
            onChange={e => { setName(e.target.value); setError('') }} />
        </div>
        <div>
          <label htmlFor="debt-type">Tipo</label>
          <select id="debt-type" value={type} onChange={e => setType(e.target.value as DebtType)}>
            {DEBT_TYPE_OPTIONS.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="debt-currency">Moeda</label>
          <select id="debt-currency" value={currency} onChange={e => setCurrency(e.target.value as Currency)}>
            <option value="EUR">EUR</option>
            <option value="CHF">CHF</option>
          </select>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="debt-owed">Valor em dívida{debt ? ' hoje (mudar define um novo ponto de partida)' : ''}</label>
          <AmountInput id="debt-owed" placeholder="0,00" value={owed}
            onChange={v => { setOwed(v); setError('') }} />
        </div>
        <div>
          <label htmlFor="debt-monthly">Prestação mensal (opcional)</label>
          <AmountInput id="debt-monthly" placeholder="—" value={monthly}
            onChange={v => { setMonthly(v); setError('') }} />
        </div>
        <div>
          <label htmlFor="debt-rate">TAN anual, % (opcional)</label>
          <AmountInput id="debt-rate" decimals={DECIMALS.rate} placeholder="ex. 3,2" value={rate}
            onChange={v => { setRate(v); setError('') }} />
        </div>
        <div className="asset-paid-hint" style={{ gridColumn: '1 / -1' }}>
          {rate.trim() !== ''
            ? 'Com TAN: em cada prestação paga, os juros (dívida × TAN / 12) não abatem — só o resto da prestação reduz a dívida.'
            : 'Sem TAN: cada prestação paga abate por inteiro ao valor em dívida.'}
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="debt-asset">Bem associado (opcional)</label>
          <select id="debt-asset" value={assetId} onChange={e => setAssetId(e.target.value)}>
            <option value="">— nenhum —</option>
            {assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>

        {hasRecurring ? (
          <div className="asset-paid-hint" style={{ gridColumn: '1 / -1' }}>
            Pagamento recorrente ligado: {linkedRecurring.map(p => `«${p.name}», dia ${p.day}`).join('; ')}.
            {' '}Marcá-lo como pago no Calendário baixa o valor em dívida.
            {monthlyValue !== null && linkedRecurring.some(p => Math.abs(p.amt - monthlyValue) >= 0.005) && ' Mudar a prestação aqui atualiza também o valor do pagamento.'}
          </div>
        ) : (
          <>
            <label className="asset-paid-toggle" style={{ gridColumn: '1 / -1' }}>
              <input type="checkbox" checked={createRecurring} onChange={e => { setCreateRecurring(e.target.checked); setError('') }} />
              Criar pagamento recorrente para a prestação
            </label>
            {createRecurring && (
              <>
                <div>
                  <label htmlFor="debt-rec-day">Dia do mês</label>
                  <input id="debt-rec-day" type="number" inputMode="numeric" min="1" max="31" value={recDay} onChange={e => { setRecDay(e.target.value); setError('') }} />
                </div>
                <div>
                  <label htmlFor="debt-rec-acc">Pago a partir de</label>
                  <select id="debt-rec-acc" value={recAccountId} onChange={e => setRecAccountId(e.target.value)}>
                    <option value="">— sem conta —</option>
                    {recAccounts.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
                  </select>
                </div>
                <div className="asset-paid-hint" style={{ gridColumn: '1 / -1' }}>
                  Aparece no Calendário como os outros pagamentos. Ao marcá-lo como pago, o valor em dívida desce.
                </div>
              </>
            )}
          </>
        )}
        {error && <div className="acc-err" role="alert">{error}</div>}
      </div>

      {/* Guardar fica fixo no fundo da folha enquanto se preenche o formulário
          (sempre visível, também com o teclado aberto) — só apresentação. */}
      <div className="sheet-save">
        <button className="msave" onClick={handleSave} disabled={saving}>Guardar</button>
      </div>

      {debt && (
        confirmingDelete ? (
          <div className="sheet-confirm" role="group" aria-label="Confirmar apagar">
            <p>Apagar «{debt.name}»?{hasRecurring && ' Tem um pagamento recorrente ligado à prestação.'}</p>
            {hasRecurring ? (
              <>
                <ul className="sheet-confirm-list">
                  <li><strong>Apagar também o pagamento recorrente</strong> — deixa de aparecer no Calendário. As prestações já pagas ficam no histórico.</li>
                  <li><strong>Manter o pagamento recorrente</strong> — continua no Calendário, só deixa de estar ligado a uma dívida.</li>
                </ul>
                <div className="sheet-confirm-btns" style={{ flexDirection: 'column' }}>
                  <button className="sheet-btn danger" onClick={() => handleDelete(true)} disabled={saving}>Apagar dívida e pagamento</button>
                  <button className="sheet-btn danger-outline" onClick={() => handleDelete(false)} disabled={saving}>Apagar só a dívida</button>
                  <button className="sheet-btn" onClick={() => setConfirmingDelete(false)} disabled={saving}>Cancelar</button>
                </div>
              </>
            ) : (
              <div className="sheet-confirm-btns">
                <button className="sheet-btn" onClick={() => setConfirmingDelete(false)} disabled={saving}>Cancelar</button>
                <button className="sheet-btn danger" onClick={() => handleDelete(false)} disabled={saving}>Apagar</button>
              </div>
            )}
          </div>
        ) : (
          <button className="sheet-del" onClick={() => setConfirmingDelete(true)}>
            Apagar dívida <Trash2 size={16} />
          </button>
        )
      )}
    </BottomSheet>
  )
}
