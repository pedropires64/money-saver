'use client'
import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Account, Asset, AssetType, AssetValueRecord, Currency, RateInfo, Transaction } from '@/lib/types'
import { ASSET_TYPE_OPTIONS } from '@/lib/assets'
import { convert, round2 } from '@/lib/currency'
import { sortAccountsForPicker } from '@/lib/accounts'
import BottomSheet from '@/components/BottomSheet'
import Sparkline from '@/components/Sparkline'
import Money from '@/components/Money'
import AmountInput from '@/components/AmountInput'
import { formatAmountInput, parseAmount } from '@/lib/money'

// Compra paga a partir de uma conta (só ao criar o bem): `amt` é o valor
// debitado na conta (na moeda da conta), `toAmt` o valor pago na moeda do bem.
export interface AssetPurchase {
  accountId: string
  amt: number
  toAmt: number
}

interface Props {
  // null = novo bem
  asset: Asset | null
  history: AssetValueRecord[]   // só deste bem
  // Transações de compra ligadas a este bem (toAssetId)
  purchaseTxns: Transaction[]
  accs: Account[]
  rateInfo: RateInfo
  onClose: () => void
  // Devolvem true quando a gravação passou — só então a sheet fecha; se
  // falhar, fica aberta com o que foi escrito (o aviso com "Tentar
  // novamente" vem de ExpenseTracker).
  onCreate: (a: Omit<Asset, 'id'>, purchase: AssetPurchase | null) => Promise<boolean>
  onUpdate: (id: string, patch: Partial<Omit<Asset, 'id'>>) => Promise<boolean>
  // alsoDeleteTxns: apagar também as transações de compra (o dinheiro volta
  // à conta) — senão ficam no histórico, sem ligação ao bem.
  onDelete: (id: string, alsoDeleteTxns: boolean) => Promise<boolean>
}

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// dd/mm/aaaa — com o ano (o toDMY da app só tem dia/mês), porque uma data
// de compra pode ter anos.
function toDMY(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

export default function AssetSheet({ asset, history, purchaseTxns, accs, rateInfo, onClose, onCreate, onUpdate, onDelete }: Props) {
  const [name, setName] = useState(asset?.name ?? '')
  const [type, setType] = useState<AssetType>(asset?.type ?? 'property')
  const [currency, setCurrency] = useState<Currency>(asset?.currency ?? 'EUR')
  const [purchaseValue, setPurchaseValue] = useState(asset ? formatAmountInput(asset.purchaseValue) : '')
  const [purchaseDate, setPurchaseDate] = useState(asset?.purchaseDate ?? todayStr())
  const [currentValue, setCurrentValue] = useState(asset ? formatAmountInput(asset.currentValue) : '')
  const [notes, setNotes] = useState(asset?.notes ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  // "Paguei a partir de uma conta" — só ao criar
  const [paidFromAccount, setPaidFromAccount] = useState(false)
  const [payAccountId, setPayAccountId] = useState('')
  const [paidAmt, setPaidAmt] = useState('')          // na moeda do bem; vazio = valor de compra
  const [debitedAmt, setDebitedAmt] = useState('')     // na moeda da conta, só se diferente; vazio = convertido

  const payAccount = accs.find(a => a.id === payAccountId) ?? null
  const payAccountList = sortAccountsForPicker(accs, currency).filter(a => a.type !== 'invest')
  const crossCurrency = !!payAccount && payAccount.currency !== currency
  const paidValue = paidAmt.trim() === '' ? parseAmount(purchaseValue) : parseAmount(paidAmt)
  const suggestedDebit = payAccount && paidValue !== null ? round2(convert(paidValue, currency, payAccount.currency, rateInfo.rate)) : null
  const beforeAccountStart = !!payAccount && purchaseDate < payAccount.startDate

  // Evolução: o valor de compra na data de compra (se não houver já um
  // registo nessa data ou antes) seguido do histórico de atualizações.
  const sortedHistory = [...history].sort((a, b) => a.date.localeCompare(b.date))
  const chartPoints = asset
    ? [
        ...(sortedHistory.length === 0 || sortedHistory[0].date > asset.purchaseDate
          ? [{ date: asset.purchaseDate, value: asset.purchaseValue }]
          : []),
        ...sortedHistory.map(h => ({ date: h.date, value: h.value })),
      ]
    : []

  async function handleSave() {
    const n = name.trim()
    if (!n) { setError('Indica um nome'); return }
    const pv = parseAmount(purchaseValue)
    if (pv === null || pv < 0) { setError('Indica o valor de compra'); return }
    if (!purchaseDate) { setError('Indica a data de compra'); return }
    // Valor atual vazio num bem novo = ainda vale o que custou.
    const cv = currentValue.trim() === '' && !asset ? pv : parseAmount(currentValue)
    if (cv === null || cv < 0) { setError('Indica o valor atual'); return }

    let purchase: AssetPurchase | null = null
    if (!asset && paidFromAccount) {
      if (!payAccount) { setError('Escolhe a conta de onde saiu o dinheiro'); return }
      const toAmt = paidAmt.trim() === '' ? pv : parseAmount(paidAmt)
      if (toAmt === null || toAmt <= 0) { setError('Indica o valor pago'); return }
      const amt = crossCurrency
        ? (debitedAmt.trim() === '' ? round2(convert(toAmt, currency, payAccount.currency, rateInfo.rate)) : parseAmount(debitedAmt))
        : toAmt
      if (amt === null || amt <= 0) { setError('Indica o valor debitado na conta'); return }
      purchase = { accountId: payAccount.id, amt, toAmt }
    }

    const fields = { name: n, type, currency, purchaseValue: pv, purchaseDate, notes: notes.trim() || null }
    setSaving(true)
    let ok: boolean
    if (asset) {
      const valueChanged = Math.abs(cv - asset.currentValue) >= 0.005
      ok = await onUpdate(asset.id, valueChanged ? { ...fields, currentValue: cv, lastUpdated: todayStr() } : fields)
    } else {
      ok = await onCreate({ ...fields, currentValue: cv, lastUpdated: todayStr() }, purchase)
    }
    setSaving(false)
    if (ok) onClose()
  }

  async function handleDelete(alsoDeleteTxns: boolean) {
    if (!asset) return
    setSaving(true)
    const ok = await onDelete(asset.id, alsoDeleteTxns)
    setSaving(false)
    if (ok) onClose()
  }

  return (
    <BottomSheet title={asset ? asset.name : 'Novo bem'} onClose={onClose}>
      {asset && chartPoints.length >= 2 && (
        <div className="asset-chart">
          <div className="cl">Evolução do valor</div>
          <Sparkline points={chartPoints} label={`Evolução do valor de ${asset.name}`} />
          <div className="asset-chart-axis">
            <span>{toDMY(chartPoints[0].date)}</span>
            <span>Atualizado a {toDMY(asset.lastUpdated)}</span>
          </div>
        </div>
      )}

      <div className="acc-add-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="asset-name">Nome</label>
          <input id="asset-name" type="text" autoFocus={!asset} value={name} placeholder="ex. Apartamento, Carro, Relógio"
            onChange={e => { setName(e.target.value); setError('') }} />
        </div>
        <div>
          <label htmlFor="asset-type">Tipo</label>
          <select id="asset-type" value={type} onChange={e => setType(e.target.value as AssetType)}>
            {ASSET_TYPE_OPTIONS.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="asset-currency">Moeda</label>
          <select id="asset-currency" value={currency} onChange={e => setCurrency(e.target.value as Currency)}>
            <option value="EUR">EUR</option>
            <option value="CHF">CHF</option>
          </select>
        </div>
        <div>
          <label htmlFor="asset-pv">Valor de compra</label>
          <AmountInput id="asset-pv" placeholder="0,00" value={purchaseValue}
            onChange={v => { setPurchaseValue(v); setError('') }} />
        </div>
        <div>
          <label htmlFor="asset-pd">Data de compra</label>
          <input id="asset-pd" type="date" value={purchaseDate} onChange={e => { setPurchaseDate(e.target.value); setError('') }} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="asset-cv">Valor atual{!asset && ' (vazio = valor de compra)'}</label>
          <AmountInput id="asset-cv" placeholder="0,00" value={currentValue}
            onChange={v => { setCurrentValue(v); setError('') }} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="asset-notes">Notas (opcional)</label>
          <textarea id="asset-notes" rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
        </div>
        {!asset && (
          <label className="asset-paid-toggle" style={{ gridColumn: '1 / -1' }}>
            <input type="checkbox" checked={paidFromAccount} onChange={e => { setPaidFromAccount(e.target.checked); setError('') }} />
            Paguei a partir de uma conta
          </label>
        )}
        {!asset && paidFromAccount && (
          <>
            <div style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="asset-pay-acc">De que conta saiu</label>
              <select id="asset-pay-acc" value={payAccountId} onChange={e => { setPayAccountId(e.target.value); setDebitedAmt(''); setError('') }}>
                <option value="">— escolhe —</option>
                {payAccountList.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
              </select>
            </div>
            <div style={{ gridColumn: crossCurrency ? undefined : '1 / -1' }}>
              <label htmlFor="asset-paid">Valor pago ({currency})</label>
              <AmountInput id="asset-paid" value={paidAmt}
                placeholder={purchaseValue || '0,00'}
                onChange={v => { setPaidAmt(v); setDebitedAmt(''); setError('') }} />
            </div>
            {crossCurrency && payAccount && (
              <div>
                <label htmlFor="asset-debited">Debitado na conta ({payAccount.currency})</label>
                <AmountInput id="asset-debited" value={debitedAmt}
                  placeholder={suggestedDebit !== null ? formatAmountInput(suggestedDebit) : '0,00'}
                  onChange={v => { setDebitedAmt(v); setError('') }} />
              </div>
            )}
            <div className="asset-paid-hint" style={{ gridColumn: '1 / -1' }}>
              {beforeAccountStart
                ? `A data de compra é anterior ao início desta conta (${toDMY(payAccount!.startDate)}) — a transação fica registada mas não altera o saldo.`
                : 'Cria uma transferência da conta para este bem: o saldo da conta desce e o valor passa a estar no bem. Não conta como despesa.'}
            </div>
          </>
        )}
        {error && <div className="acc-err" role="alert">{error}</div>}
      </div>

      {/* Guardar fica fixo no fundo da folha enquanto se preenche o formulário
          (sempre visível, também com o teclado aberto) — só apresentação. */}
      <div className="sheet-save">
        <button className="msave" onClick={handleSave} disabled={saving}>Guardar</button>
      </div>

      {asset && purchaseTxns.length > 0 && (
        <div className="asset-paid-info">
          {purchaseTxns.map(t => {
            const acc = accs.find(a => a.id === t.accountId)
            return (
              <div key={t.id}>
                Pago a partir de {acc ? acc.name : 'uma conta apagada'}: <Money amount={t.amt} currency={t.currency} /> a {toDMY(t.date)}
              </div>
            )
          })}
        </div>
      )}

      {asset && sortedHistory.length > 0 && (
        <>
          <div className="slbl">Histórico de valor</div>
          <div className="catlist">
            {[...sortedHistory].reverse().map(h => (
              <div className="catlist-row" key={h.id}>
                <span className="catlist-name">{toDMY(h.date)}</span>
                <span className="catlist-val" style={{ marginLeft: 'auto' }}><Money amount={h.value} currency={asset.currency} /></span>
              </div>
            ))}
          </div>
        </>
      )}

      {asset && (
        confirmingDelete ? (
          purchaseTxns.length > 0 ? (
            <div className="sheet-confirm" role="group" aria-label="Confirmar apagar">
              <p>
                Apagar «{asset.name}» e o histórico de valores? Este bem tem {purchaseTxns.length === 1 ? 'uma transação de compra' : `${purchaseTxns.length} transações de compra`}.
              </p>
              <ul className="sheet-confirm-list">
                <li><strong>Apagar também a transação</strong> — o dinheiro volta à conta (como se a compra não tivesse acontecido).</li>
                <li><strong>Manter a transação</strong> — o dinheiro fica gasto e a compra continua no histórico da conta (ex. vendeste ou deste o bem).</li>
              </ul>
              <div className="sheet-confirm-btns" style={{ flexDirection: 'column' }}>
                <button className="sheet-btn danger" onClick={() => handleDelete(true)} disabled={saving}>Apagar bem e transação</button>
                <button className="sheet-btn danger-outline" onClick={() => handleDelete(false)} disabled={saving}>Apagar só o bem</button>
                <button className="sheet-btn" onClick={() => setConfirmingDelete(false)} disabled={saving}>Cancelar</button>
              </div>
            </div>
          ) : (
            <div className="sheet-confirm" role="group" aria-label="Confirmar apagar">
              <p>Apagar «{asset.name}» e o histórico de valores?</p>
              <div className="sheet-confirm-btns">
                <button className="sheet-btn" onClick={() => setConfirmingDelete(false)} disabled={saving}>Cancelar</button>
                <button className="sheet-btn danger" onClick={() => handleDelete(false)} disabled={saving}>Apagar</button>
              </div>
            </div>
          )
        ) : (
          <button className="sheet-del" onClick={() => setConfirmingDelete(true)}>
            Apagar bem <Trash2 size={16} />
          </button>
        )
      )}
    </BottomSheet>
  )
}
