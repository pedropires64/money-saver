'use client'
import { useState } from 'react'
import { EmptyState } from '@/components/ui/States'
import { ChevronLeft, PiggyBank, Plus, Trash2, X } from 'lucide-react'
import { Account, Asset, Currency, Position, RateInfo, Transaction } from '@/lib/types'
import { catLabel, MN } from '@/lib/constants'
import { computeAccountBalance, computeAccountLiquidity, computePositionsValue } from '@/lib/balance'
import { ACCOUNT_TYPE_OPTIONS } from '@/lib/accounts'
import { accountTypeIcon, txnIcon } from '@/lib/iconMap'
import IconBox, { SpecIcon } from '@/components/ui/IconBox'
import { toDMY } from '@/lib/currency'
import { today } from '@/lib/recurring'
import Money from '@/components/Money'
import AmountInput from '@/components/AmountInput'
import { formatAmountInput, parseAmount } from '@/lib/money'

interface Props {
  account: Account
  allTxns: Transaction[]
  accs: Account[]
  positions: Position[]
  assets: Asset[]
  displayCurrency: Currency
  rateInfo: RateInfo
  onBack: () => void
  onAdjustBalance: (account: Account, newBalance: number) => void
  // "Atualizar saldo" (conta manual remunerada, ex. Revolut RPA): só quando
  // presente — a diferença vira juros (a mais) ou ajuste (a menos)
  onUpdateBalance?: (account: Account, realBalance: number) => void
  onEditAcc: (id: string, patch: Partial<Pick<Account, 'name' | 'type' | 'currency' | 'emoji'>>) => void
  onDeleteAcc: (id: string) => void
  onDeleteTxn: (id: number) => void
  addLabel: string
  onAdd: () => void
  // saídas do banco ainda sem visto nesta conta (moeda da conta, ≤ 0; ver
  // review.ts): entram no saldo mostrado, não no ponto de partida do ajuste
  pending?: number
}

function dayLabel(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00')
  const diffDays = Math.round((today().getTime() - d.getTime()) / 86400000)
  if (diffDays === 0) return 'Hoje'
  if (diffDays === 1) return 'Ontem'
  return `${d.getDate()} de ${MN[d.getMonth()]}`
}

export default function ContaDetalhe({
  account, allTxns, accs, positions, assets, rateInfo, onBack, onAdjustBalance, onUpdateBalance, onEditAcc, onDeleteAcc, onDeleteTxn, addLabel, onAdd, pending = 0,
}: Props) {
  const [updating, setUpdating] = useState(false)
  const [updateVal, setUpdateVal] = useState('')
  const [adjusting, setAdjusting] = useState(false)
  const [adjustVal, setAdjustVal] = useState('')
  const [editingName, setEditingName] = useState(false)
  const [nameVal, setNameVal] = useState(account.name)
  const [nameError, setNameError] = useState('')

  function isDuplicate(name: string, currency: Currency): boolean {
    const n = name.trim().toLowerCase()
    return accs.some(a => a.id !== account.id && a.name.trim().toLowerCase() === n && a.currency === currency)
  }

  function commitName() {
    setEditingName(false)
    const name = nameVal.trim()
    if (!name || name === account.name) { setNameVal(account.name); return }
    if (isDuplicate(name, account.currency)) { setNameError('Já existe uma conta com este nome e moeda'); setNameVal(account.name); return }
    setNameError('')
    onEditAcc(account.id, { name })
  }

  function handleCurrencyChange(nextCurrency: Currency) {
    if (isDuplicate(account.name, nextCurrency)) { setNameError('Já existe uma conta com este nome e moeda'); return }
    setNameError('')
    onEditAcc(account.id, { currency: nextCurrency })
  }

  function handleDeleteAccount() {
    const count = allTxns.filter(t => t.accountId === account.id || t.toAccountId === account.id).length
    const msg = count > 0
      ? `Eliminar ${account.name}? Tem ${count} transaç${count === 1 ? 'ão' : 'ões'} associada${count === 1 ? '' : 's'} — ${count === 1 ? 'fica' : 'ficam'} marcada${count === 1 ? '' : 's'} como "Sem conta", nunca são apagadas.`
      : `Eliminar ${account.name}?`
    if (confirm(msg)) { onDeleteAcc(account.id); onBack() }
  }

  const ownPositions = positions.filter(p => p.accountId === account.id)
  const hasPositions = account.type === 'invest' && ownPositions.length > 0
  const balance = computeAccountBalance(account, allTxns, positions, rateInfo)
  // Conta de investimento com posições: saldo = Posições + Liquidez; o ajuste
  // de saldo mexe só na liquidez (o valor das posições muda-se em cada uma).
  const positionsValue = hasPositions ? computePositionsValue(account, positions, rateInfo) : 0
  const liquidity = hasPositions ? computeAccountLiquidity(account, allTxns, positions) : balance
  // O que se mostra inclui as saídas ainda sem visto; Ajustar e Atualizar
  // saldo partem de balance/liquidity, sem elas (comparam com o banco).
  const shownBalance = balance + pending
  const shownLiquidity = liquidity + pending
  const movimentos = allTxns
    .filter(t => t.accountId === account.id || t.toAccountId === account.id)
    .filter(t => t.date >= account.startDate)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  const groups: Array<{ date: string; items: Transaction[] }> = []
  movimentos.forEach(t => {
    const last = groups[groups.length - 1]
    if (last && last.date === t.date) last.items.push(t)
    else groups.push({ date: t.date, items: [t] })
  })

  function startAdjust() {
    setAdjustVal(formatAmountInput(liquidity))
    setAdjusting(true)
  }

  function commitAdjust() {
    setAdjusting(false)
    const v = parseAmount(adjustVal)
    if (v === null) return
    onAdjustBalance(account, positionsValue + v)
  }

  function startUpdate() {
    setUpdateVal(formatAmountInput(balance))
    setUpdating(true)
  }

  function commitUpdate() {
    const v = parseAmount(updateVal)
    setUpdating(false)
    if (v === null || !onUpdateBalance) return
    onUpdateBalance(account, v)
  }

  const adjustInput = (
    <AmountInput
      allowNegative className={`mamt acc-adjust${hasPositions ? ' acc-adjust--sm' : ''}`} autoFocus value={adjustVal}
      onChange={setAdjustVal}
      onBlur={commitAdjust}
      onKeyDown={e => { if (e.key === 'Enter') commitAdjust(); if (e.key === 'Escape') setAdjusting(false) }}
    />
  )

  // Só apresentação: o valor do campo de ajuste não inclui as saídas sem visto.
  const adjustNote = pending < 0 ? <div className="acc-adjust-note">Sem saídas por rever</div> : null

  function positionName(id: string): string {
    return positions.find(p => p.id === id)?.name ?? 'posição'
  }

  function accountName(id: string | null | undefined): string {
    if (!id) return 'Sem conta'
    const a = accs.find(x => x.id === id)
    return a ? a.name : 'Sem conta'
  }

  // valor + sinal a mostrar do ponto de vista desta conta (transferência:
  // negativo se saiu daqui, positivo se entrou; ajuste/despesa/receita: accountAmt ?? amt)
  function amountForThisAccount(t: Transaction): number {
    if (t.txnType === 'transfer') return t.accountId === account.id ? -t.amt : (t.toAmt ?? t.amt)
    return t.accountAmt ?? t.amt
  }

  return (
    <div className="ds-scope acc-screen">
      <div className="screen-top">
        <button className="screen-back" onClick={onBack} aria-label="voltar"><ChevronLeft size={20} /></button>
        <IconBox icon={accountTypeIcon(account.type).icon} />
        <div className="screen-title">{account.name}</div>
        <button className="desktop-add-btn" onClick={onAdd}>
          <Plus size={16} /> {addLabel}
        </button>
      </div>

      <div className="card acc-balance">
        <div className="cl">Saldo</div>
        {hasPositions ? (
          <>
            <div className="cv">
              <Money amount={shownBalance} currency={account.currency} />
            </div>
            <div className="bal-split">
              <div className="bal-split-row">
                <span className="bal-split-lbl">Posições</span>
                <span className="bal-split-val"><Money amount={positionsValue} currency={account.currency} /></span>
              </div>
              <div className="bal-split-row">
                <span className="bal-split-lbl">Liquidez</span>
                {adjusting ? adjustInput : (
                  <span className="bal-split-val bal-split-tap" onClick={startAdjust} title="Tocar para ajustar a liquidez">
                    <Money amount={shownLiquidity} currency={account.currency} />
                  </span>
                )}
              </div>
              {adjusting && adjustNote}
            </div>
          </>
        ) : adjusting ? <>{adjustInput}{adjustNote}</> : (
          <div className="cv acc-balance-tap" onClick={startAdjust} title="Tocar para ajustar o saldo">
            <Money amount={shownBalance} currency={account.currency} />
          </div>
        )}
      </div>

      {/* Edição da conta (atualizar saldo, nome, tipo, moeda, apagar) com o
          padrão das folhas — só apresentação, os handlers são os mesmos. */}
      <div className="ds-scope acc-edit">
      {onUpdateBalance && (
        <div className="card upd-card">
          {updating ? (
            <>
              <div className="cl">Saldo real (como aparece no banco)</div>
              <AmountInput
                allowNegative className="mamt" autoFocus value={updateVal} onChange={setUpdateVal}
                onKeyDown={e => { if (e.key === 'Enter') commitUpdate(); if (e.key === 'Escape') setUpdating(false) }}
                style={{ fontSize: 24 }}
              />
              <div className="upd-note">A diferença a mais fica como receita «Juros»; a menos, como ajuste de saldo (fora das estatísticas).</div>
              <div className="upd-actions">
                <button className="ds-btn ds-btn--secondary" onClick={() => setUpdating(false)}>Cancelar</button>
                <button className="ds-btn ds-btn--primary" onClick={commitUpdate}>Registar diferença</button>
              </div>
            </>
          ) : (
            <button className="upd-open" onClick={startUpdate}>
              <PiggyBank size={16} aria-hidden="true" /> Atualizar saldo
              <span className="upd-hint">acertar com o saldo real e registar os juros</span>
            </button>
          )}
        </div>
      )}

      <div className="card acc-edit-card">
        <div className="cl">Nome</div>
        {editingName ? (
          <input
            className="ani" type="text" autoFocus value={nameVal}
            onChange={e => setNameVal(e.target.value)}
            onBlur={commitName}
            onKeyDown={e => { if (e.key === 'Enter') commitName(); if (e.key === 'Escape') { setEditingName(false); setNameVal(account.name) } }}
          />
        ) : (
          <div className="an" onClick={() => { setEditingName(true); setNameError('') }}>{account.name}</div>
        )}
        {nameError && <div className="acc-err">{nameError}</div>}

        <div className="acc-edit-grid">
          <label className="acc-edit-field">
            <span className="cl">Tipo</span>
            <select className="atype" value={account.type} onChange={e => onEditAcc(account.id, { type: e.target.value as Account['type'] })}>
              {ACCOUNT_TYPE_OPTIONS.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}
            </select>
          </label>
          <label className="acc-edit-field">
            <span className="cl">Moeda</span>
            <select className="acur" value={account.currency} onChange={e => handleCurrencyChange(e.target.value as Currency)}>
              <option value="EUR">EUR</option>
              <option value="CHF">CHF</option>
            </select>
          </label>
        </div>
      </div>

      <button className="sheet-del" onClick={handleDeleteAccount}>
        Apagar conta <Trash2 size={16} />
      </button>
      </div>

      <div className="slbl">Movimentos</div>
      {groups.length === 0 ? (
        <div className="tbl"><EmptyState title="Ainda sem movimentos" text="As despesas, receitas e transferências desta conta aparecem aqui." /></div>
      ) : groups.map(g => (
        <div key={g.date} className="day-group">
          <div className="day-group-lbl">{dayLabel(g.date)}</div>
          <div className="tbl">
            {g.items.map(t => {
              const isTransfer = t.txnType === 'transfer'
              const isAdjustment = t.txnType === 'adjustment'
              const amt = amountForThisAccount(t)
              // compra de um bem: transferência ligada a um bem (toAssetId)
              const asset = t.toAssetId ? assets.find(a => a.id === t.toAssetId) ?? null : null
              const isAssetPurchase = isTransfer && !!asset
              return (
                <div key={t.id} className="tr txn-tr">
                  {/* mesma linha do Histórico (ícone, nome, valor); aqui não abre
                      edição, por isso o ✕ fica sempre visível à direita */}
                  <div className="txn-open acc-mov">
                  <span className="td txn-date">{toDMY(t.date)}</span>
                  <SpecIcon spec={txnIcon(t, isAssetPurchase ? asset : null)} compact className="txn-icon" />
                  <span className="txn-main">
                    <span className="tn">{t.desc}</span>
                    <span className="tc">
                      {isAssetPurchase
                        ? `Compra de ${asset!.name}`
                        : isTransfer && t.toPositionId && t.accountId === account.id && t.toAccountId === account.id
                        ? `Da liquidez para ${positionName(t.toPositionId)}`
                        : isTransfer
                        ? (t.accountId === account.id ? `Para ${accountName(t.toAccountId)}` : `De ${accountName(t.accountId)}`)
                        : isAdjustment ? 'Ajuste de saldo' : catLabel(t.cat)}
                    </span>
                  </span>
                  <span className={`ta ${amt >= 0 ? 'pos' : 'neg'}`}>
                    <Money amount={amt} currency={account.currency} showSign />
                  </span>
                  </div>
                  <button className="xbtn xbtn--del" onClick={() => onDeleteTxn(t.id)} aria-label={`eliminar ${t.desc}`}><X size={16} /></button>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
