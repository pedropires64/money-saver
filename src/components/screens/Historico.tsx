'use client'
import { useEffect, useState } from 'react'
import { Pencil, X, Check, Trash2 } from 'lucide-react'
import { Account, Asset, Currency, Position, RateInfo, Transaction } from '@/lib/types'
import { CATS, catLabel, MN } from '@/lib/constants'
import { txnIcon } from '@/lib/iconMap'
import { SpecIcon } from '@/components/ui/IconBox'
import { today } from '@/lib/recurring'
import { toDMY, convert, round2 } from '@/lib/currency'
import { sortAccountsForPicker } from '@/lib/accounts'
import Money from '@/components/Money'
import AmountInput from '@/components/AmountInput'
import { formatAmountInput, parseAmount } from '@/lib/money'
import UnderlineTabs from '@/components/ui/UnderlineTabs'
import { formatAmount } from '@/lib/format'
import { EmptyState } from '@/components/ui/States'

const TYPE_TABS = [
  { value: 'expense', label: 'Despesa' }, { value: 'income', label: 'Receita' }, { value: 'transfer', label: 'Transferência' },
] as const

interface Props {
  txns: Transaction[]
  accs: Account[]
  assets: Asset[]
  positions: Position[]
  rateInfo: RateInfo
  onAdd: (payload: Omit<Transaction, 'id'>) => void
  onEdit: (id: number, patch: Partial<Omit<Transaction, 'id'>>) => void
  onDelete: (id: number) => void
  lastCurrency: Currency
}

type SimpleType = 'expense' | 'income' | 'transfer'

interface EditState {
  desc: string
  cat: string
  amt: string
  currency: Currency
  date: string
  accountId: string | null
}

function dayLabel(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00')
  const diffDays = Math.round((today().getTime() - d.getTime()) / 86400000)
  if (diffDays === 0) return 'Hoje'
  if (diffDays === 1) return 'Ontem'
  return `${d.getDate()} de ${MN[d.getMonth()]}`
}

function toEditState(t: Transaction): EditState {
  return { desc: t.desc, cat: t.cat, amt: formatAmountInput(Math.abs(t.amt)), currency: t.currency, date: t.date, accountId: t.accountId }
}

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function Historico({ txns, accs, assets, positions, rateInfo, onAdd, onEdit, onDelete, lastCurrency }: Props) {
  const [filterCat, setFilterCat] = useState('')
  const [type, setType] = useState<SimpleType>('expense')
  const [desc, setDesc] = useState('')
  const [cat, setCat] = useState('comida')
  const [amt, setAmt] = useState('')
  const [currency, setCurrency] = useState<Currency>(lastCurrency)
  const [accountId, setAccountId] = useState<string>('')
  const [toAccountId, setToAccountId] = useState<string>('')
  const [convertedAmt, setConvertedAmt] = useState('')
  const [error, setError] = useState('')
  const [date, setDate] = useState(todayStr())
  const [editingId, setEditingId] = useState<number | null>(null)
  const [edit, setEdit] = useState<EditState | null>(null)
  // Movimento que não se edita (transferência simples, ajuste) aberto com um
  // toque na linha: só mostra "Apagar transação" (só apresentação).
  const [actionsId, setActionsId] = useState<number | null>(null)

  const filtered = filterCat ? txns.filter(t => t.cat === filterCat) : txns
  const sorted = [...filtered].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  const groups: Array<{ date: string; items: Transaction[] }> = []
  sorted.forEach(t => {
    const last = groups[groups.length - 1]
    if (last && last.date === t.date) last.items.push(t)
    else groups.push({ date: t.date, items: [t] })
  })

  const originAccount = accs.find(a => a.id === accountId) || null
  const destAccount = accs.find(a => a.id === toAccountId) || null
  const crossCurrency = type === 'transfer'
    ? !!(originAccount && destAccount && originAccount.currency !== destAccount.currency)
    : !!(originAccount && originAccount.currency !== currency)
  const originList = sortAccountsForPicker(accs, currency)
  const destList = sortAccountsForPicker(accs, originAccount?.currency ?? currency).filter(a => a.id !== accountId)

  // Recalcula sempre que algo relevante muda — evita ler estado desatualizado
  // (o problema de chamar isto a seguir a um setState na mesma função).
  useEffect(() => {
    const a = Math.abs(parseAmount(amt) ?? 0)
    if (type === 'transfer' && originAccount && destAccount && originAccount.currency !== destAccount.currency) {
      setConvertedAmt(formatAmountInput(round2(convert(a, originAccount.currency, destAccount.currency, rateInfo.rate))))
    } else if (type !== 'transfer' && originAccount && originAccount.currency !== currency) {
      setConvertedAmt(formatAmountInput(round2(convert(a, currency, originAccount.currency, rateInfo.rate))))
    } else {
      setConvertedAmt('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, amt, currency, accountId, toAccountId, rateInfo.rate])

  function selectOrigin(id: string) {
    setAccountId(id)
    if (type !== 'transfer') return
    // A conta de destino nunca é a mesma; o valor passa a estar na moeda da origem.
    if (id && id === toAccountId) setToAccountId('')
    const acc = accs.find(a => a.id === id)
    if (acc) setCurrency(acc.currency)
  }

  function selectType(t: SimpleType) {
    setType(t)
    if (t === 'transfer' && originAccount) {
      setCurrency(originAccount.currency)
      if (toAccountId === accountId) setToAccountId('')
    }
  }

  function resetAddForm() {
    setDesc('')
    setAmt('')
    setAccountId('')
    setToAccountId('')
    setConvertedAmt('')
    setError('')
  }

  function handleAdd() {
    const a = parseAmount(amt)
    if (a === null || a === 0) { setError('Indica um valor válido'); return }
    if (!date) { setError('Indica uma data'); return }
    if (!accountId) { setError('Escolhe uma conta'); return }
    if (type === 'transfer' && !toAccountId) { setError('Escolhe a conta de destino'); return }
    if (type === 'transfer' && toAccountId === accountId) { setError('As contas têm de ser diferentes'); return }

    if (type === 'transfer') {
      const toAmtVal = crossCurrency ? (parseAmount(convertedAmt) || Math.abs(a)) : Math.abs(a)
      onAdd({
        desc: desc.trim() || 'Transferência', cat: 'outros', amt: Math.abs(a), date,
        // O valor enviado está na moeda da conta de origem (é o que sai dela).
        currency: originAccount?.currency ?? currency,
        txnType: 'transfer', accountId, toAccountId, toAmt: toAmtVal,
      })
    } else {
      const signed = type === 'expense' ? -Math.abs(a) : Math.abs(a)
      const accountAmtRaw = crossCurrency ? (parseAmount(convertedAmt) || Math.abs(a)) : null
      const accountAmtVal = accountAmtRaw === null ? null : (type === 'expense' ? -accountAmtRaw : accountAmtRaw)
      onAdd({
        desc: desc.trim() || catLabel(cat), cat, amt: signed, date, currency,
        txnType: type, accountId, accountAmt: accountAmtVal,
      })
    }
    resetAddForm()
  }

  function startEdit(t: Transaction) {
    setEditingId(t.id)
    setEdit(toEditState(t))
  }

  function cancelEdit() {
    setEditingId(null)
    setEdit(null)
  }

  // Toque na linha: abre a edição (ou, se não for editável, só o apagar).
  function openRow(t: Transaction, editable: boolean) {
    if (editable) { setActionsId(null); startEdit(t) } else { cancelEdit(); setActionsId(t.id) }
  }

  // "Apagar transação" dentro da edição: pede confirmação e usa o mesmo onDelete.
  function confirmDelete(t: Transaction) {
    if (!confirm(`Apagar "${t.desc}"?`)) return
    cancelEdit()
    setActionsId(null)
    onDelete(t.id)
  }

  const deleteInEdit = (t: Transaction) => (
    <button type="button" className="txn-edit-del" onClick={() => confirmDelete(t)}>
      <Trash2 size={16} aria-hidden="true" /> Apagar transação
    </button>
  )

  function saveEdit(t: Transaction) {
    if (!edit) return
    const a = parseAmount(edit.amt)
    if (!edit.desc || a === null || a === 0 || !edit.date) return
    // Compra de um bem: só descrição, valor e data — o tipo, a conta e o bem
    // de destino ficam (para a ligação ao bem nunca se perder). O valor é o
    // debitado na conta; o valor no bem (toAmt) acompanha-o na mesma proporção
    // quando as moedas são diferentes.
    // "Investir" (transferência para uma posição, a partir de outra conta ou
    // da liquidez da própria conta): igual — a conta e a posição ficam, por
    // isso aqui não se aplica a regra de as contas serem diferentes. A
    // posição acompanha a diferença de toAmt (ver handleEditTxn).
    if (isAssetPurchase(t) || isPositionInvest(t)) {
      const amt = Math.abs(a)
      const toAmt = t.toAmt != null && t.amt !== 0 ? round2(t.toAmt * (amt / t.amt)) : amt
      onEdit(t.id, { desc: edit.desc, amt, toAmt, date: edit.date })
      cancelEdit()
      return
    }
    const signed = t.amt < 0 ? -Math.abs(a) : Math.abs(a)
    onEdit(t.id, { desc: edit.desc, cat: edit.cat, amt: signed, currency: edit.currency, date: edit.date, accountId: edit.accountId })
    cancelEdit()
  }

  // Compra de um bem: transferência ligada a um bem (toAssetId). Se o bem
  // for apagado mantendo a transação, a ligação desaparece e ela volta a
  // aparecer como uma transferência normal (sem destino, não editável).
  function isAssetPurchase(t: Transaction): boolean {
    return t.txnType === 'transfer' && !!t.toAssetId
  }

  // "Investir": transferência ligada a uma posição que ainda existe.
  function isPositionInvest(t: Transaction): boolean {
    return t.txnType === 'transfer' && !!t.toPositionId && positions.some(p => p.id === t.toPositionId)
  }

  function positionLabel(id: string | null | undefined): string {
    const p = id ? positions.find(x => x.id === id) : null
    return p ? p.name : 'Posição'
  }

  function assetLabel(id: string | null | undefined): string {
    const a = id ? assets.find(x => x.id === id) : null
    return a ? a.name : 'Bem'
  }

  // Transferência entre moedas diferentes: o que o destino recebeu (na moeda dele).
  function receivedOther(t: Transaction): number | null {
    const dest = t.toAccountId ? accs.find(x => x.id === t.toAccountId) : null
    if (!dest || dest.currency === t.currency || t.toAmt == null) return null
    return t.toAmt
  }

  function accountLabel(id: string | null | undefined): string {
    if (!id) return 'Sem conta'
    const a = accs.find(x => x.id === id)
    return a ? a.name : 'Sem conta'
  }

  return (
    <div className="ds-scope hist-screen">
      <section className="ds-card hist-new" aria-label="Nova transação">
      <UnderlineTabs label="Tipo de transação" value={type} onChange={selectType} tabs={TYPE_TABS} />

      {/* Ordem: Descrição · Categoria + Valor · Moeda + Data · Conta(s) · botão.
          Numa transferência não há categoria e a moeda é a da conta de origem,
          por isso a linha passa a Valor + Data. */}
      <div className="txn-form">
        <div className="fld fld-full">
          <label htmlFor="txn-desc">Descrição</label>
          <input id="txn-desc" type="text" placeholder={type === 'transfer' ? 'Transferência' : 'Descrição'} value={desc} onChange={e => { setDesc(e.target.value); setError('') }} />
        </div>
        {type !== 'transfer' && (
          <div className="fld">
            <label htmlFor="txn-cat">Categoria</label>
            <select id="txn-cat" value={cat} onChange={e => setCat(e.target.value)}>
              {CATS.map(c => <option key={c.k} value={c.k}>{catLabel(c.k)}</option>)}
            </select>
          </div>
        )}
        <div className="fld">
          <label htmlFor="txn-amt">Valor{type === 'transfer' && originAccount ? ` (${originAccount.currency})` : ''}</label>
          <AmountInput id="txn-amt" placeholder="0,00" value={amt} onChange={v => { setAmt(v); setError('') }} />
        </div>
        {type !== 'transfer' && (
          <div className="fld">
            <label htmlFor="txn-cur">Moeda</label>
            <select id="txn-cur" value={currency} onChange={e => setCurrency(e.target.value as Currency)}>
              <option value="EUR">EUR</option>
              <option value="CHF">CHF</option>
            </select>
          </div>
        )}
        <div className="fld">
          <label htmlFor="txn-date">Data</label>
          <input id="txn-date" type="date" value={date} onChange={e => setDate(e.target.value)} />
        </div>

        <div className="fld fld-full">
          <label htmlFor="txn-acc">{type === 'transfer' ? 'De que conta' : type === 'expense' ? 'De que conta saiu' : 'Para que conta entrou'}</label>
          <select id="txn-acc" value={accountId} onChange={e => selectOrigin(e.target.value)}>
            <option value="">— escolhe —</option>
            {originList.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
          </select>
        </div>
        {type === 'transfer' && (
          <div className="fld fld-full">
            <label htmlFor="txn-to">Para que conta</label>
            <select id="txn-to" value={toAccountId} onChange={e => setToAccountId(e.target.value)}>
              <option value="">— escolhe —</option>
              {destList.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
            </select>
          </div>
        )}
        {crossCurrency && (
          <div className="fld fld-full">
            <label htmlFor="txn-conv">
              ≈ {type === 'expense' ? 'Debitado' : type === 'income' ? 'Creditado' : 'Recebido'} na conta ({type === 'transfer' ? destAccount?.currency : originAccount?.currency}) — editável
            </label>
            <AmountInput id="txn-conv" value={convertedAmt} onChange={setConvertedAmt} />
          </div>
        )}
        {error && <div className="acc-err" role="alert">{error}</div>}
        <button type="button" className="ds-btn ds-btn--primary ds-btn--block fld-full" onClick={handleAdd}>
          {type === 'expense' ? 'Adicionar despesa' : type === 'income' ? 'Adicionar receita' : 'Transferir'}
        </button>
      </div>
      </section>

      <div className="hist-head">
        <div className="slbl">Transações <span className="hist-count">{filtered.length}</span></div>
        <select className="hist-filter" aria-label="Filtrar por categoria" value={filterCat} onChange={e => setFilterCat(e.target.value)}>
          <option value="">Todas</option>
          {CATS.map(c => <option key={c.k} value={c.k}>{catLabel(c.k)}</option>)}
        </select>
      </div>

      {groups.length === 0 ? (
        <div className="tbl"><EmptyState title={filterCat ? `Sem transações em ${catLabel(filterCat)} neste mês` : 'Sem transações neste mês'} text={filterCat ? undefined : 'As despesas, receitas e transferências do mês aparecem aqui, agrupadas por dia.'} /></div>
      ) : groups.map(g => (
        <div key={g.date} className="day-group">
          <div className="day-group-lbl">{dayLabel(g.date)}</div>
          <div className="tbl">
            {g.items.map(t => {
              if (editingId === t.id && edit && (isAssetPurchase(t) || isPositionInvest(t))) {
                const invest = isPositionInvest(t)
                return (
                  <div key={t.id} className="rp-form txn-edit">
                    <div className="rp-form-row">
                      <div style={{ gridColumn: '1 / -1' }}><label>Descrição</label><input type="text" value={edit.desc} onChange={e => setEdit({ ...edit, desc: e.target.value })} /></div>
                    </div>
                    <div className="rp-form-row">
                      <div><label>Valor ({t.currency})</label><AmountInput value={edit.amt} onChange={v => setEdit({ ...edit, amt: v })} /></div>
                      <div style={{ gridColumn: '2 / -1' }}><label>Data</label><input type="date" value={edit.date} onChange={e => setEdit({ ...edit, date: e.target.value })} /></div>
                    </div>
                    <div className="rp-form-row">
                      <div style={{ gridColumn: '1 / -1', fontSize: 11, color: 'var(--ds-label)' }}>
                        {invest
                          ? <>{t.accountId === t.toAccountId ? `Liquidez de ${accountLabel(t.accountId)}` : accountLabel(t.accountId)} → {positionLabel(t.toPositionId)} · a conta e a posição não se mudam aqui</>
                          : <>{accountLabel(t.accountId)} → {assetLabel(t.toAssetId)} · a conta e o bem não se mudam aqui</>}
                      </div>
                    </div>
                    <div className="rp-form-actions">
                      <button className="aok" onClick={() => saveEdit(t)}><Check size={16} /> Guardar</button>
                      <button className="acancel" onClick={cancelEdit}><X size={16} /> Cancelar</button>
                    </div>
                    {deleteInEdit(t)}
                  </div>
                )
              }
              if (editingId === t.id && edit) {
                return (
                  <div key={t.id} className="rp-form txn-edit">
                    <div className="rp-form-row">
                      <div style={{ gridColumn: '1 / -1' }}><label>Descrição</label><input type="text" value={edit.desc} onChange={e => setEdit({ ...edit, desc: e.target.value })} /></div>
                    </div>
                    <div className="rp-form-row txn-edit-row-amt">
                      <div className="txn-edit-cat"><label>Categoria</label>
                        <select value={edit.cat} onChange={e => setEdit({ ...edit, cat: e.target.value })}>
                          {CATS.map(c => <option key={c.k} value={c.k}>{catLabel(c.k)}</option>)}
                        </select>
                      </div>
                      <div><label>Valor</label><AmountInput value={edit.amt} onChange={v => setEdit({ ...edit, amt: v })} /></div>
                      <div><label>Moeda</label>
                        <select value={edit.currency} onChange={e => setEdit({ ...edit, currency: e.target.value as Currency })}>
                          <option value="EUR">EUR</option>
                          <option value="CHF">CHF</option>
                        </select>
                      </div>
                    </div>
                    <div className="rp-form-row txn-edit-row-when">
                      <div><label>Data</label><input type="date" value={edit.date} onChange={e => setEdit({ ...edit, date: e.target.value })} /></div>
                      <div><label>Conta</label>
                        <select value={edit.accountId ?? ''} onChange={e => setEdit({ ...edit, accountId: e.target.value || null })}>
                          <option value="">Sem conta</option>
                          {sortAccountsForPicker(accs, edit.currency).map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
                        </select>
                      </div>
                    </div>
                    <div className="rp-form-actions">
                      <button className="aok" onClick={() => saveEdit(t)}><Check size={16} /> Guardar</button>
                      <button className="acancel" onClick={cancelEdit}><X size={16} /> Cancelar</button>
                    </div>
                    {deleteInEdit(t)}
                  </div>
                )
              }
              const pos = t.amt > 0
              const isTransfer = t.txnType === 'transfer'
              const isAdjustment = t.txnType === 'adjustment'
              const purchase = isAssetPurchase(t)
              const invest = isPositionInvest(t)
              const noEdit = (isTransfer && !purchase && !invest) || isAdjustment
              const received = isTransfer && !purchase ? receivedOther(t) : null
              const receivedCur = received !== null ? accs.find(x => x.id === t.toAccountId)?.currency : undefined
              return (
                <div key={t.id} className={`tr txn-tr${actionsId === t.id ? ' is-open' : ''}`}>
                  {/* Toque na linha (iPhone e iPad na vertical): abre a edição. No
                      layout largo o lápis e o ✕ continuam à direita. */}
                  <button
                    type="button" className="txn-open"
                    onClick={() => openRow(t, !noEdit)}
                    aria-label={`${noEdit ? 'Opções de' : 'Editar'} ${t.desc}, ${formatAmount(isTransfer ? -t.amt : t.amt, t.currency, { sign: isTransfer ? 'auto' : 'always' })}`}
                    aria-expanded={noEdit ? actionsId === t.id : undefined}
                  >
                    <span className="td txn-date">{toDMY(t.date)}</span>
                    <SpecIcon spec={txnIcon(t, purchase ? assets.find(x => x.id === t.toAssetId) : null)} compact className="txn-icon" />
                    <span className="txn-main">
                      <span className="tn">{t.desc}</span>
                      <span className="tc">
                        {purchase
                          ? `${accountLabel(t.accountId)} → ${assetLabel(t.toAssetId)}`
                          : invest
                          ? `${t.accountId === t.toAccountId ? `Liquidez de ${accountLabel(t.accountId)}` : accountLabel(t.accountId)} → ${positionLabel(t.toPositionId)}`
                          : isTransfer
                          ? <>{accountLabel(t.accountId)} → {accountLabel(t.toAccountId)}{received !== null && receivedCur && <> · <Money amount={received} currency={receivedCur} /></>}</>
                          : isAdjustment
                            ? accountLabel(t.accountId)
                            : `${catLabel(t.cat)} · ${accountLabel(t.accountId)}`}
                      </span>
                    </span>
                    {/* Transferência não é despesa nem receita — cor neutra, nunca verde/vermelho.
                        Ajuste já é uma mudança real ao saldo, mantém a cor pelo sinal. */}
                    <span className={`ta ${isTransfer ? '' : (pos ? 'pos' : 'neg')}`}><Money amount={isTransfer ? -t.amt : t.amt} currency={t.currency} showSign={!isTransfer} /></span>
                  </button>
                  {noEdit ? (
                    <span className="txn-btn-slot" />
                  ) : (
                    <button className="xbtn" onClick={() => startEdit(t)} aria-label={`editar ${t.desc}`}><Pencil size={16} /></button>
                  )}
                  <button className="xbtn xbtn--del" onClick={() => onDelete(t.id)} aria-label={`eliminar ${t.desc}`}><X size={16} /></button>
                  {actionsId === t.id && (
                    <div className="txn-actions">
                      <span className="txn-actions-note">{isAdjustment ? 'Os ajustes de saldo não se editam.' : 'As transferências entre contas não se editam aqui.'}</span>
                      {deleteInEdit(t)}
                      <button type="button" className="ds-btn ds-btn--secondary txn-actions-close" onClick={() => setActionsId(null)}>Fechar</button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
