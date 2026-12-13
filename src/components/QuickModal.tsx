'use client'
import { useEffect, useRef, useState } from 'react'
import { X, ChevronLeft, TriangleAlert } from 'lucide-react'
import { CATS, CURRENCY_SYMBOL, catLabel } from '@/lib/constants'
import { Account, Currency, Position, RateInfo, Transaction } from '@/lib/types'
import { convert, round2 } from '@/lib/currency'
import { PendingByAccount, computeAccountBalance, computeAccountLiquidity, pendingOf } from '@/lib/balance'
import { sortAccountsForPicker } from '@/lib/accounts'
import { accountTypeIcon } from '@/lib/iconMap'
import IconBox from '@/components/ui/IconBox'
import { setLastAccountForCurrency } from '@/lib/settings'
import Money from '@/components/Money'
import AmountInput from '@/components/AmountInput'
import { formatAmountInput, parseAmount } from '@/lib/money'
import UnderlineTabs from '@/components/ui/UnderlineTabs'
import { useKeyboardInset } from '@/lib/useKeyboardInset'

const TYPE_TABS = [
  { value: 'expense', label: 'Despesa' }, { value: 'income', label: 'Receita' }, { value: 'transfer', label: 'Transferência' },
] as const

interface Props {
  isOpen: boolean
  onClose: () => void
  onSave: (payload: Omit<Transaction, 'id'>) => void
  lastCurrency: Currency
  accs: Account[]
  allTxns: Transaction[]
  positions: Position[]
  rateInfo: RateInfo
  // Pré-seleciona a conta de origem — usado quando o botão + é tocado a
  // partir do detalhe de uma conta bancária/dinheiro ("novo movimento com
  // essa conta já selecionada", ver src/lib/contextualAdd.ts).
  initialAccountId?: string | null
  // saídas do banco ainda sem visto, por conta (ver review.ts)
  pendingByAccount?: PendingByAccount
}

type SimpleType = 'expense' | 'income' | 'transfer'

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function QuickModal({ isOpen, onClose, onSave, lastCurrency, accs, allTxns, positions, rateInfo, initialAccountId, pendingByAccount }: Props) {
  const amtRef = useRef<HTMLInputElement>(null)
  useKeyboardInset(isOpen)
  const [step, setStep] = useState<1 | 2>(1)
  const [type, setType] = useState<SimpleType>('expense')
  const [amt, setAmt] = useState('')
  const [currency, setCurrency] = useState<Currency>(lastCurrency)
  const [cat, setCat] = useState('comida')
  const [desc, setDesc] = useState('')
  const [accountId, setAccountId] = useState<string | null>(null)
  const [toAccountId, setToAccountId] = useState<string | null>(null)
  const [convertedAmt, setConvertedAmt] = useState('')
  const [error, setError] = useState('')

  // Repõe tudo de raiz sempre que o modal abre (nunca a meio de uma edição) —
  // "voltar ao passo 1" dentro da mesma abertura preserva o que já foi escrito.
  useEffect(() => {
    if (!isOpen) return
    const initialAccount = initialAccountId ? accs.find(a => a.id === initialAccountId) : null
    setStep(1)
    setType('expense')
    setAmt('')
    setCurrency(initialAccount?.currency ?? lastCurrency)
    setCat('comida')
    setDesc('')
    setAccountId(initialAccountId ?? null)
    setToAccountId(null)
    setConvertedAmt('')
    setError('')
    setTimeout(() => amtRef.current?.focus(), 120)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [isOpen, onClose])

  const originAccount = accs.find(a => a.id === accountId) || null
  const destAccount = accs.find(a => a.id === toAccountId) || null
  const crossCurrency = type === 'transfer'
    ? !!(originAccount && destAccount && originAccount.currency !== destAccount.currency)
    : !!(originAccount && originAccount.currency !== currency)

  function suggestedConverted(fromCur: Currency, toCur: Currency, value: number): string {
    return formatAmountInput(round2(convert(value, fromCur, toCur, rateInfo.rate)))
  }

  // Valor sugerido na outra moeda (editável): numa transferência, o que a
  // conta de destino recebe; numa despesa/receita noutra moeda, o que é
  // debitado/creditado na conta. Vazio quando as moedas coincidem.
  function recalcConverted(origin: Account | null, dest: Account | null, cur: Currency, amtText: string) {
    const a = Math.abs(parseAmount(amtText) ?? 0)
    if (type === 'transfer') {
      if (origin && dest && origin.currency !== dest.currency) setConvertedAmt(suggestedConverted(origin.currency, dest.currency, a))
      else setConvertedAmt('')
    } else if (origin && origin.currency !== cur) {
      setConvertedAmt(suggestedConverted(cur, origin.currency, a))
    } else {
      setConvertedAmt('')
    }
  }

  function handleAdvance() {
    const a = parseAmount(amt)
    if (a === null || a === 0) { setError('Indica um valor válido'); return }
    setError('')
    // O valor pode ter mudado ao voltar ao passo 1 — a conversão acompanha-o.
    const cur = type === 'transfer' && originAccount ? originAccount.currency : currency
    if (cur !== currency) setCurrency(cur)
    recalcConverted(originAccount, destAccount, cur, amt)
    setStep(2)
  }

  function handleAmtKey(e: React.KeyboardEvent) {
    if (e.key === 'Enter') handleAdvance()
  }

  function selectOrigin(id: string) {
    setAccountId(id)
    const acc = accs.find(a => a.id === id) ?? null
    if (type === 'transfer') {
      // Numa transferência o valor enviado está sempre na moeda da conta de
      // origem (é o que sai dela). A conta de destino nunca é a mesma.
      const dest = toAccountId === id ? null : destAccount
      if (toAccountId === id) setToAccountId(null)
      if (acc) setCurrency(acc.currency)
      recalcConverted(acc, dest, acc?.currency ?? currency, amt)
    } else {
      recalcConverted(acc, null, currency, amt)
    }
  }

  function selectDest(id: string) {
    setToAccountId(id)
    recalcConverted(originAccount, accs.find(a => a.id === id) ?? null, currency, amt)
  }

  // Saldo prospetivo da conta de origem (despesa/transferência) — só avisa, nunca bloqueia.
  // Numa conta de investimento com posições, o dinheiro sai da liquidez.
  function prospectiveBalance(): number | null {
    if (type === 'income' || !originAccount) return null
    const current = computeAccountLiquidity(originAccount, allTxns, positions) + pendingOf(pendingByAccount, originAccount.id)
    const a = Math.abs(parseAmount(amt) ?? 0)
    // Numa transferência sai sempre o valor enviado (já na moeda da origem);
    // o valor convertido é o que o destino recebe.
    const debited = type !== 'transfer' && crossCurrency ? (parseAmount(convertedAmt) ?? 0) : a
    return current - debited
  }
  const prospective = prospectiveBalance()

  function resetAfterSave() {
    setStep(1)
    setAmt('')
    setDesc('')
    setAccountId(null)
    setToAccountId(null)
    setConvertedAmt('')
    setError('')
  }

  function handleSave() {
    const a = Math.abs(parseAmount(amt) ?? 0)
    if (!accountId) { setError('Escolhe uma conta'); return }
    if (type === 'transfer' && !toAccountId) { setError('Escolhe a conta de destino'); return }
    if (type === 'transfer' && toAccountId === accountId) { setError('As contas têm de ser diferentes'); return }

    if (type === 'transfer') {
      const toAmtVal = crossCurrency ? (parseAmount(convertedAmt) || a) : a
      onSave({
        desc: desc.trim() || 'Transferência', cat: 'outros', amt: a, date: todayStr(), currency: originAccount?.currency ?? currency,
        txnType: 'transfer', accountId, toAccountId: toAccountId, toAmt: toAmtVal,
      })
    } else {
      const signedAmt = type === 'expense' ? -a : a
      const accountAmtRaw = crossCurrency ? (parseAmount(convertedAmt) || a) : null
      const accountAmtVal = accountAmtRaw === null ? null : (type === 'expense' ? -accountAmtRaw : accountAmtRaw)
      onSave({
        desc: desc.trim() || catLabel(cat), cat, amt: signedAmt, date: todayStr(), currency,
        txnType: type, accountId, accountAmt: accountAmtVal,
      })
    }
    if (type !== 'transfer') setLastAccountForCurrency(currency, accountId)
    resetAfterSave()
  }

  function renderAccountRow(a: Account, selected: boolean, onClick: () => void) {
    const bal = computeAccountBalance(a, allTxns, positions, rateInfo) + pendingOf(pendingByAccount, a.id)
    return (
      <button key={a.id} type="button" className={`acct-pick-row${selected ? ' on' : ''}`} onClick={onClick}>
        <IconBox icon={accountTypeIcon(a.type).icon} compact />
        <div className="acct-pick-main">
          <div className="acct-pick-name">{a.name}</div>
          <div className="acct-pick-sub">{a.currency}</div>
        </div>
        <div className="acct-pick-val"><Money amount={bal} currency={a.currency} /></div>
      </button>
    )
  }

  const originList = sortAccountsForPicker(accs, currency)
  const destList = sortAccountsForPicker(accs, originAccount?.currency ?? currency).filter(a => a.id !== accountId)

  return (
    <>
      <div className={`modal-bg${isOpen ? ' open' : ''}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div className="modal ds-scope" role="dialog" aria-modal="true" aria-label={step === 2 ? 'Escolher conta' : 'Nova transação'}>
          {/* pega só visual (iPhone): fecha-se no ✕ ou tocando fora */}
          <div className="sheet-handle modal-handle" aria-hidden="true" />
          <div className="modal-top">
            <div className="modal-title">
              {step === 2 ? (type === 'expense' ? 'De que conta saiu?' : type === 'income' ? 'Para que conta entrou?' : 'Transferência') : 'Nova transação'}
            </div>
            <button className="mclose" onClick={onClose} aria-label="fechar"><X size={16} /></button>
          </div>

          {step === 1 && (
            <>
              <UnderlineTabs label="Tipo de transação" value={type} onChange={setType} tabs={TYPE_TABS} />
              <div className="mrow">
                <label>{type === 'transfer' ? 'Valor enviado' : 'Valor'}</label>
                <div className="mamt-wrap">
                  <select className="mamt-cur" value={currency} onChange={e => setCurrency(e.target.value as Currency)} aria-label="moeda">
                    <option value="EUR">€</option>
                    <option value="CHF">CHF</option>
                  </select>
                  <AmountInput
                    ref={amtRef} placeholder="0,00" className="mamt"
                    value={amt} onChange={v => { setAmt(v); setError('') }} onKeyDown={handleAmtKey}
                  />
                </div>
                {error && <div className="qm-err">{error}</div>}
              </div>
              {type !== 'transfer' && (
                <div className="mrow">
                  <label>Categoria</label>
                  <select value={cat} onChange={e => setCat(e.target.value)}>
                    {CATS.map(c => <option key={c.k} value={c.k}>{catLabel(c.k)}</option>)}
                  </select>
                </div>
              )}
              <div className="mrow">
                <label>Descrição (opcional)</label>
                <input type="text" placeholder="Descrição" value={desc} onChange={e => setDesc(e.target.value)} onKeyDown={handleAmtKey} />
              </div>
              <button className="ds-btn ds-btn--primary ds-btn--block modal-primary" onClick={handleAdvance}>Seguinte</button>
            </>
          )}

          {step === 2 && (
            <>
              {type !== 'transfer' && (
                <div className="acct-pick-list">
                  {originList.map(a => renderAccountRow(a, accountId === a.id, () => selectOrigin(a.id)))}
                </div>
              )}
              {type === 'transfer' && (
                <>
                  {originAccount && (
                    <div className="transfer-sent">
                      Enviado <Money amount={Math.abs(parseAmount(amt) ?? 0)} currency={originAccount.currency} />
                    </div>
                  )}
                  <div className="step-title">De que conta saiu?</div>
                  <div className="acct-pick-list">
                    {originList.map(a => renderAccountRow(a, accountId === a.id, () => selectOrigin(a.id)))}
                  </div>
                  <div className="step-title">Para que conta entrou?</div>
                  <div className="acct-pick-list">
                    {destList.map(a => renderAccountRow(a, toAccountId === a.id, () => selectDest(a.id)))}
                  </div>
                </>
              )}

              {crossCurrency && (type === 'transfer' ? destAccount : originAccount) && (
                <div className="mrow">
                  <label className="conv-line">
                    ≈ {CURRENCY_SYMBOL[(type === 'transfer' ? destAccount : originAccount)!.currency]} {convertedAmt || '0,00'} será {type === 'expense' ? 'debitado' : type === 'income' ? 'creditado' : 'recebido'} na conta — ajusta se for diferente
                  </label>
                  <div className="conv-input-wrap">
                    <AmountInput value={convertedAmt} onChange={setConvertedAmt} />
                    <span>{type === 'transfer' ? destAccount?.currency : originAccount?.currency}</span>
                  </div>
                </div>
              )}

              {type !== 'income' && prospective !== null && prospective < 0 && (
                <div className="neg-warn"><TriangleAlert size={16} /> {originAccount?.type === 'invest' && positions.some(p => p.accountId === originAccount.id) ? 'A liquidez desta conta fica negativa' : 'Esta conta fica com saldo negativo'}</div>
              )}

              {error && <div className="qm-err">{error}</div>}

              <div className="step-actions">
                <button className="ds-btn ds-btn--secondary step-back-btn" onClick={() => setStep(1)} aria-label="voltar ao passo 1"><ChevronLeft size={20} /></button>
                <button className="ds-btn ds-btn--primary modal-primary" style={{ flex: 1 }} onClick={handleSave}>Guardar</button>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  )
}
