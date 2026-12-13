'use client'
import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { Account, Asset, AssetValueRecord, Currency, Debt, Position, PositionValueRecord, RateInfo, RecurringPayment, Transaction } from '@/lib/types'
import { convert } from '@/lib/currency'
import { PendingByAccount, computeAccountBalance, pendingOf } from '@/lib/balance'
import { ACCOUNT_TYPE_OPTIONS, PatrimonyGroup, patrimonyGroup } from '@/lib/accounts'
import { accountTypeIcon, assetTypeIcon, debtTypeIcon } from '@/lib/iconMap'
import IconBox from '@/components/ui/IconBox'
import { PatrimonyCategory, assetTypeLabel, computeAssetChange, computeAssetNetValue, computeDebtStatus, computePatrimonyTotals, debtTypeLabel } from '@/lib/assets'
import Money from '@/components/Money'
import BottomSheet from '@/components/BottomSheet'
import AssetSheet, { AssetPurchase } from '@/components/sheets/AssetSheet'
import DebtSheet, { DebtRecurringRequest } from '@/components/sheets/DebtSheet'
import AmountInput from '@/components/AmountInput'
import Amount from '@/components/ui/Amount'
import { formatPercent } from '@/lib/format'
import { parseAmount } from '@/lib/money'
import DeltaChip from '@/components/ui/DeltaChip'
import SparkLine from '@/components/ui/SparkLine'
import { periodChange } from '@/lib/balanceHistory'
import { patrimonyHistory } from '@/lib/patrimonyHistory'

// Pedido de "adicionar" vindo de fora da página (botão + contextual, menu do
// long-press — ver src/lib/contextualAdd.ts): 'menu' pergunta o quê, os
// outros abrem logo o formulário certo. `n` muda a cada pedido.
export interface PatrimonioAddRequest {
  kind: 'menu' | 'account' | 'asset' | 'debt'
  n: number
}

interface Props {
  accs: Account[]
  allTxns: Transaction[]
  positions: Position[]
  displayCurrency: Currency
  rateInfo: RateInfo
  onOpenDetail: (id: string) => void
  onAddAcc: (acc: Omit<Account, 'id'>) => void
  assets: Asset[]
  assetHistory: AssetValueRecord[]
  // Só leitura: valores reais das posições, para a variação do Investido.
  positionHistory: PositionValueRecord[]
  onCreateAsset: (a: Omit<Asset, 'id'>, purchase: AssetPurchase | null) => Promise<boolean>
  onUpdateAsset: (id: string, patch: Partial<Omit<Asset, 'id'>>) => Promise<boolean>
  onDeleteAsset: (id: string, alsoDeleteTxns: boolean) => Promise<boolean>
  debts: Debt[]
  recurring: RecurringPayment[]
  onCreateDebt: (d: Omit<Debt, 'id'>, recurring: DebtRecurringRequest | null) => Promise<boolean>
  onUpdateDebt: (id: string, patch: Partial<Omit<Debt, 'id'>>, recurring: DebtRecurringRequest | null) => Promise<boolean>
  onDeleteDebt: (id: string, alsoDeleteRecurring: boolean) => Promise<boolean>
  addRequest: PatrimonioAddRequest
  // saídas do banco ainda sem visto, por conta (ver review.ts)
  pendingByAccount?: PendingByAccount
}

// null = fechada; 'new' = novo bem; senão o id do bem a editar
type AssetSheetState = null | 'new' | { id: string }
type DebtSheetState = AssetSheetState

const GROUP_ORDER: PatrimonyGroup[] = ['disponivel', 'investido', 'receber']
const GROUP_LABELS: Record<PatrimonyGroup, string> = { disponivel: 'Disponível', investido: 'Investido', receber: 'A receber' }
// Discriminação do topo: as três categorias de contas + bens (as dívidas
// aparecem à parte, a subtrair).
const CATEGORY_ORDER: PatrimonyCategory[] = ['disponivel', 'investido', 'receber', 'bens']
const CATEGORY_LABELS: Record<PatrimonyCategory, string> = { ...GROUP_LABELS, bens: 'Bens' }

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function Patrimonio({
  accs, allTxns, positions, displayCurrency, rateInfo, onOpenDetail, onAddAcc,
  assets, assetHistory, positionHistory, onCreateAsset, onUpdateAsset, onDeleteAsset,
  debts, recurring, onCreateDebt, onUpdateDebt, onDeleteDebt, addRequest, pendingByAccount,
}: Props) {
  const [addingAcc, setAddingAcc] = useState(false)
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState<Account['type']>('bank')
  const [newCurrency, setNewCurrency] = useState<Currency>('EUR')
  const [newVal, setNewVal] = useState('')
  const [addError, setAddError] = useState('')

  const [assetSheet, setAssetSheet] = useState<AssetSheetState>(null)
  const [debtSheet, setDebtSheet] = useState<DebtSheetState>(null)
  const [addMenuOpen, setAddMenuOpen] = useState(false)

  // Abre o formulário/menu quando o botão + contextual pede (ver addRequest
  // em ExpenseTracker.tsx) — ajusta o estado durante o render em vez de um
  // efeito, para não disparar um setState síncrono dentro de useEffect.
  const [seenAddRequest, setSeenAddRequest] = useState(addRequest.n)
  if (addRequest.n !== seenAddRequest) {
    setSeenAddRequest(addRequest.n)
    if (addRequest.n > 0) {
      if (addRequest.kind === 'menu') setAddMenuOpen(true)
      if (addRequest.kind === 'account') setAddingAcc(true)
      if (addRequest.kind === 'asset') setAssetSheet('new')
      if (addRequest.kind === 'debt') setDebtSheet('new')
    }
  }

  const editingAsset = assetSheet && assetSheet !== 'new' ? assets.find(a => a.id === assetSheet.id) ?? null : null
  const assetsTotal = assets.reduce((s, a) => s + convert(a.currentValue, a.currency, displayCurrency, rateInfo.rate), 0)
  const editingDebt = debtSheet && debtSheet !== 'new' ? debts.find(d => d.id === debtSheet.id) ?? null : null
  const debtStatusOf = (d: Debt) => computeDebtStatus(d, recurring, allTxns, rateInfo)
  const debtsTotal = debts.reduce((s, d) => s + convert(debtStatusOf(d).balance, d.currency, displayCurrency, rateInfo.rate), 0)

  const balanceOf = (a: Account) => computeAccountBalance(a, allTxns, positions, rateInfo) + pendingOf(pendingByAccount, a.id)
  const toDisp = (a: Account) => convert(balanceOf(a), a.currency, displayCurrency, rateInfo.rate)

  // Património total = contas + investimentos + bens − dívidas (ver
  // computePatrimonyTotals em src/lib/assets.ts).
  const totals = computePatrimonyTotals(accs, allTxns, positions, assets, debts, recurring, displayCurrency, rateInfo, pendingByAccount)

  const groups: Record<PatrimonyGroup, Account[]> = { disponivel: [], investido: [], receber: [] }
  accs.forEach(a => groups[patrimonyGroup(a)].push(a))
  const groupTotal = (g: PatrimonyGroup) => groups[g].reduce((s, a) => s + toDisp(a), 0)
  const groupTotals: Record<PatrimonyGroup, number> = {
    disponivel: groupTotal('disponivel'), investido: groupTotal('investido'), receber: groupTotal('receber'),
  }
  // % de cada categoria no total bruto (antes das dívidas)
  const sumAbs = CATEGORY_ORDER.reduce((s, c) => s + Math.abs(totals.byCategory[c]), 0) || 1
  const pctOf = (c: PatrimonyCategory) => Math.round((Math.abs(totals.byCategory[c]) / sumAbs) * 100)
  // Variação de cada categoria no último mês (ver src/lib/patrimonyHistory.ts);
  // sem pontos reais suficientes → "—" e sem gráfico.
  const today = todayStr()
  const history = useMemo(
    () => patrimonyHistory({ accs, txns: allTxns, positions, positionHistory, assets, assetHistory, displayCurrency, rateInfo, pendingByAccount }, '1M', today),
    [accs, allTxns, positions, positionHistory, assets, assetHistory, displayCurrency, rateInfo, today, pendingByAccount],
  )

  function isDuplicate(name: string, currency: Currency): boolean {
    const n = name.trim().toLowerCase()
    return accs.some(a => a.name.trim().toLowerCase() === n && a.currency === currency)
  }

  function resetAddForm() {
    setAddingAcc(false)
    setNewName('')
    setNewType('bank')
    setNewCurrency('EUR')
    setNewVal('')
    setAddError('')
  }

  function handleSaveNewAcc() {
    const name = newName.trim()
    if (!name) { setAddError('Nome obrigatório'); return }
    if (isDuplicate(name, newCurrency)) { setAddError('Já existe uma conta com este nome e moeda'); return }
    onAddAcc({ name, type: newType, currency: newCurrency, startingBalance: parseAmount(newVal) ?? 0, startDate: todayStr() })
    resetAddForm()
  }

  function handleAddKey(e: React.KeyboardEvent) {
    if (e.key === 'Enter') handleSaveNewAcc()
    if (e.key === 'Escape') resetAddForm()
  }

  function renderAssetCard(a: Asset) {
    const change = computeAssetChange(a)
    const changeCls = change.amount > 0.005 ? 'pos' : change.amount < -0.005 ? 'neg' : ''
    const showConv = a.currency !== displayCurrency
    const net = computeAssetNetValue(a, debts, recurring, allTxns, rateInfo)
    return (
      <button key={a.id} className="asset-card" onClick={() => setAssetSheet({ id: a.id })}>
        <IconBox icon={assetTypeIcon(a.type).icon} />
        <div className="asset-card-main">
          <div className="asset-card-name">{a.name}</div>
          <div className="asset-card-type">{assetTypeLabel(a.type)} · {a.currency}</div>
        </div>
        <div className="asset-card-right">
          <div className="asset-card-val"><Money amount={a.currentValue} currency={a.currency} /></div>
          {showConv && <div className="asset-card-sub"><Money amount={convert(a.currentValue, a.currency, displayCurrency, rateInfo.rate)} currency={displayCurrency} /></div>}
          <div className={`asset-card-sub ${changeCls}`} aria-label="diferença face ao valor de compra">
            <Money amount={change.amount} currency={a.currency} showSign />
            {change.pct !== null && ` (${formatPercent(change.pct / 100)})`}
          </div>
          {net !== null && (
            <div className="asset-card-sub asset-card-net">Líquido <Money amount={net} currency={a.currency} /></div>
          )}
        </div>
      </button>
    )
  }

  function renderDebtCard(d: Debt) {
    const st = debtStatusOf(d)
    const asset = d.assetId ? assets.find(a => a.id === d.assetId) ?? null : null
    const meta = [
      debtTypeLabel(d.type),
      d.annualRate != null ? `TAN ${String(d.annualRate).replace('.', ',')}%` : null,
      asset ? asset.name : null,
    ].filter(Boolean).join(' · ')
    return (
      <button key={d.id} className="asset-card" onClick={() => setDebtSheet({ id: d.id })}>
        <IconBox icon={debtTypeIcon(d.type).icon} />
        <div className="asset-card-main">
          <div className="asset-card-name">{d.name}</div>
          <div className="asset-card-type">{meta}</div>
          {d.monthlyPayment != null && (
            <div className="asset-card-type"><Money amount={d.monthlyPayment} currency={d.currency} />/mês</div>
          )}
        </div>
        <div className="asset-card-right">
          <div className="asset-card-val neg"><Money amount={-st.balance} currency={d.currency} /></div>
          {d.currency !== displayCurrency && (
            <div className="asset-card-sub"><Money amount={-convert(st.balance, d.currency, displayCurrency, rateInfo.rate)} currency={displayCurrency} /></div>
          )}
          {d.annualRate != null && (
            <div className="asset-card-sub">Juros pagos <Money amount={st.interestPaid} currency={d.currency} /></div>
          )}
        </div>
      </button>
    )
  }

  function renderAccountRow(a: Account) {
    const bal = balanceOf(a)
    const showConv = a.currency !== displayCurrency
    return (
      <button key={a.id} className="ar2 ar2-btn" onClick={() => onOpenDetail(a.id)}>
        <IconBox icon={accountTypeIcon(a.type).icon} />
        <div className="ar2-main">
          <div className="an">{a.name}</div>
          <div className="ar2-meta-ro">{a.currency}</div>
        </div>
        <div className="ar2-right">
          <div className="av ar2-val"><Money amount={bal} currency={a.currency} /></div>
          {showConv && <div className="ar2-conv"><Money amount={toDisp(a)} currency={displayCurrency} /></div>}
        </div>
      </button>
    )
  }

  return (
    <div className="home ds-scope">
      <section className="ds-hero ds-glow ds-glow--bleed patrim-hero" aria-label="Património total">
        <div className="ds-label">Património total</div>
        <div className="ds-hero-amount">
          <Amount value={totals.total} currency={displayCurrency} size="xl" />
        </div>
        <div className="ds-hero-meta patrim-subtotals">
          <span className="patrim-subtotal"><Amount value={totals.byCurrency.EUR} currency="EUR" /></span>
          <span className="patrim-subtotal"><Amount value={totals.byCurrency.CHF} currency="CHF" /></span>
          <span className="ds-label">por moeda, sem conversão</span>
        </div>
      </section>

      <div className="card patrim-card">
        <div className="patrim-card-head"><span className="cl">Distribuição</span><span className="ds-label">variação num mês</span></div>
        <div className="patrim-bar" aria-hidden="true">
          {CATEGORY_ORDER.map(c => totals.byCategory[c] !== 0 && (
            <div key={c} className={`patrim-bar-seg ${c}`} style={{ width: `${(Math.abs(totals.byCategory[c]) / sumAbs) * 100}%` }} />
          ))}
        </div>
        <div className="patrim-breakdown">
          {CATEGORY_ORDER.map(c => {
            const pts = history[c]
            const change = periodChange(pts)
            return (
              <div key={c} className="patrim-breakdown-row">
                <span className="patrim-breakdown-name"><i className={`patrim-legend-dot ${c}`} />{CATEGORY_LABELS[c]} <span className="patrim-breakdown-pct">{pctOf(c)}%</span></span>
                <span className="patrim-breakdown-spark">
                  {pts.length > 1 && <SparkLine values={pts.map(p => p.value)} height={24} change={change?.amount} label={`${CATEGORY_LABELS[c]}, último mês`} />}
                </span>
                <span className="patrim-breakdown-val">
                  <Money amount={totals.byCategory[c]} currency={displayCurrency} />
                  <DeltaChip ratio={change ? change.ratio : null} label="num mês" />
                </span>
              </div>
            )
          })}
          {(debts.length > 0 || totals.debts > 0) && (
            <div className="patrim-breakdown-row debts">
              <span className="patrim-breakdown-name"><i className="patrim-legend-dot dividas" />Dívidas</span>
              <span className="patrim-breakdown-spark" />
              <span className="patrim-breakdown-val"><Money amount={-totals.debts} currency={displayCurrency} /></span>
            </div>
          )}
        </div>
      </div>

      {GROUP_ORDER.map(g => groups[g].length > 0 && (
        <div key={g}>
          <div className="patrim-group-head">
            <div className="slbl">{GROUP_LABELS[g]}</div>
            <div className="patrim-group-val"><Money amount={groupTotals[g]} currency={displayCurrency} /></div>
          </div>
          <div className="acc-wrap">
            {groups[g].map(renderAccountRow)}
          </div>
        </div>
      ))}

      <div className="patrim-group-head">
        <div className="slbl">Bens</div>
        {assets.length > 0 && <div className="patrim-group-val"><Money amount={assetsTotal} currency={displayCurrency} /></div>}
      </div>
      {assets.length > 0 && <div className="asset-list">{assets.map(renderAssetCard)}</div>}
      <div className="acc-wrap">
        <button className="ar-add" onClick={() => setAssetSheet('new')}><Plus size={16} className="ds-icon ds-icon--accent" aria-hidden="true" />Adicionar bem (imóvel, veículo, outro)</button>
      </div>

      <div className="patrim-group-head">
        <div className="slbl">Dívidas</div>
        {debts.length > 0 && <div className="patrim-group-val neg"><Money amount={-debtsTotal} currency={displayCurrency} /></div>}
      </div>
      {debts.length > 0 && <div className="asset-list">{debts.map(renderDebtCard)}</div>}
      <div className="acc-wrap">
        <button className="ar-add" onClick={() => setDebtSheet('new')}><Plus size={16} className="ds-icon ds-icon--accent" aria-hidden="true" />Adicionar dívida (crédito habitação, automóvel, outro)</button>
      </div>

      <div className="slbl">Nova conta</div>
      {addingAcc ? (
        <div className="acc-add-row acc-add-form">
          <div><label>Nome</label><input type="text" value={newName} autoFocus onChange={e => setNewName(e.target.value)} onKeyDown={handleAddKey} /></div>
          <div><label>Tipo</label>
            <select value={newType} onChange={e => setNewType(e.target.value as Account['type'])} onKeyDown={handleAddKey}>
              {ACCOUNT_TYPE_OPTIONS.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}
            </select>
          </div>
          <div><label>Moeda</label>
            <select value={newCurrency} onChange={e => setNewCurrency(e.target.value as Currency)} onKeyDown={handleAddKey}>
              <option value="EUR">EUR</option>
              <option value="CHF">CHF</option>
            </select>
          </div>
          <div><label>Saldo inicial</label><AmountInput allowNegative placeholder="0,00" value={newVal} onChange={setNewVal} onKeyDown={handleAddKey} /></div>
          {/* Cancelar | Guardar com texto, como nas folhas (mesmos handlers; Enter e Esc continuam) */}
          <div className="acc-add-actions">
            <button className="ds-btn ds-btn--secondary" onClick={resetAddForm} title="cancelar (Esc)">Cancelar</button>
            <button className="ds-btn ds-btn--primary" onClick={handleSaveNewAcc} aria-label="guardar nova conta" title="guardar (Enter)">Guardar</button>
          </div>
          {addError && <div className="acc-err">{addError}</div>}
        </div>
      ) : (
        <div className="acc-wrap">
          <button className="ar-add" onClick={() => setAddingAcc(true)}><Plus size={16} className="ds-icon ds-icon--accent" aria-hidden="true" />Adicionar conta</button>
        </div>
      )}

      {addMenuOpen && (
        <BottomSheet title="Adicionar" onClose={() => setAddMenuOpen(false)}>
          <div className="sheet-choice">
            <button onClick={() => { setAddMenuOpen(false); setAddingAcc(true) }}>
              <IconBox icon={accountTypeIcon('bank').icon} />
              <span>Conta<small>Banco, dinheiro, investimento, a receber</small></span>
            </button>
            <button onClick={() => { setAddMenuOpen(false); setAssetSheet('new') }}>
              <IconBox icon={assetTypeIcon('property').icon} />
              <span>Bem<small>Imóvel, veículo, relógio ou outro</small></span>
            </button>
            <button onClick={() => { setAddMenuOpen(false); setDebtSheet('new') }}>
              <IconBox icon={debtTypeIcon('mortgage').icon} />
              <span>Dívida<small>Crédito habitação, automóvel ou outro</small></span>
            </button>
          </div>
        </BottomSheet>
      )}

      {(assetSheet === 'new' || editingAsset) && (
        <AssetSheet
          key={editingAsset?.id ?? 'new'}
          asset={editingAsset}
          history={editingAsset ? assetHistory.filter(h => h.assetId === editingAsset.id) : []}
          purchaseTxns={editingAsset ? allTxns.filter(t => t.toAssetId === editingAsset.id) : []}
          accs={accs}
          rateInfo={rateInfo}
          onClose={() => setAssetSheet(null)}
          onCreate={onCreateAsset}
          onUpdate={onUpdateAsset}
          onDelete={onDeleteAsset}
        />
      )}

      {(debtSheet === 'new' || editingDebt) && (
        <DebtSheet
          key={editingDebt?.id ?? 'new'}
          debt={editingDebt}
          status={editingDebt ? debtStatusOf(editingDebt) : null}
          linkedRecurring={editingDebt ? recurring.filter(p => p.debtId === editingDebt.id) : []}
          assets={assets}
          accs={accs}
          onClose={() => setDebtSheet(null)}
          onCreate={onCreateDebt}
          onUpdate={onUpdateDebt}
          onDelete={onDeleteDebt}
        />
      )}
    </div>
  )
}
