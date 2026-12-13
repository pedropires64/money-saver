'use client'
import { useState, useEffect, useRef, useMemo } from 'react'
import dynamic from 'next/dynamic'
import { Settings, Plus, ArrowLeftRight } from 'lucide-react'
import { Transaction, Account, BudgetMap, AppSettings, RateInfo, Currency, RecurringPayment, Position, PositionValueRecord, Asset, AssetValueRecord, Debt } from '@/lib/types'
import {
  loadTransactions, addTransaction, updateTransaction, deleteTransaction, loadAccounts, updateAccount, addAccount, deleteAccount,
  loadBudgets, updateBudget, loadRecurringPayments, addRecurringPayment, updateRecurringPayment, deleteRecurringPayment,
  loadPositions, addPosition, updatePosition, deletePosition, loadPositionHistory, addPositionValueRecord,
  loadAssets, addAsset, updateAsset, deleteAsset, loadAssetHistory, addAssetValueRecord,
  loadDebts, addDebt, updateDebt, deleteDebt,
  loadSettings, saveSettings, loadTrackedIndices, completeOnboarding, isDemoMode,
  loadBankReview, acceptReviewItems, ignoreBankTxns, unignoreBankTxns, saveHolderName, addOwnRule, deleteOwnRule, applyCorrections, undoCorrection, BankReviewData,
} from '@/lib/db'
import { AcceptPayload, buildReview, pendingOutflow, unreviewedOutflowByAccount } from '@/lib/review'
import Revisao from './screens/Revisao'
import Correcao from './screens/Correcao'
import ReviewCard from './ReviewCard'
import { getLastCurrency, setLastCurrency, setDemoOverride, DEFAULT_SETTINGS, addRejectedPair, getRejectedPairs } from '@/lib/settings'
import { DEFAULT_TRACKED_INDICES, TrackedIndex } from '@/lib/marketData'
import { catLabel } from '@/lib/constants'
import { getExchangeRate } from '@/lib/rates'
import { isPaid } from '@/lib/recurring'
import { balanceUpdateTxn, computeAccountBalance } from '@/lib/balance'
import type { OwnAccountRule } from '@/lib/bankRules'
import { Correction, findCorrections } from '@/lib/corrections'
import { round2 } from '@/lib/currency'
import { getContextualAdd, quickMenuExcluding, AddAction, AddScreen } from '@/lib/contextualAdd'
import BackHeader from './BackHeader'
import Fab from './Fab'
import Toasts, { ToastItem } from './Toast'
import Welcome from './Welcome'
import Categorias from './screens/Categorias'
import Historico from './screens/Historico'
import ContaDetalhe from './screens/ContaDetalhe'
import PosicaoDetalhe from './screens/PosicaoDetalhe'
import DefinicoesSheet from './sheets/DefinicoesSheet'
import PositionModal from './sheets/PositionModal'
import InvestModal, { InvestPayload } from './sheets/InvestModal'
import Patrimonio, { PatrimonioAddRequest } from './pages/Patrimonio'
import { AssetPurchase } from './sheets/AssetSheet'
import { DebtRecurringRequest } from './sheets/DebtSheet'
import { computeDebtStatus, debtRecurringStyle } from '@/lib/assets'
import Investimentos from './pages/Investimentos'
import { ListLoading } from './ui/States'

// Disponivel usa Chart.js (document/canvas), tal como vários outros ecrãs já
// usavam — tem de ser importado sem SSR. Património/Investimentos (por agora)
// não precisam.
const Disponivel = dynamic(() => import('./pages/Disponivel'), { ssr: false })
const Calendario = dynamic(() => import('./tabs/Calendario'), { ssr: false })
const QuickModal = dynamic(() => import('./QuickModal'), { ssr: false })
const BudgetSheet = dynamic(() => import('./sheets/BudgetSheet'), { ssr: false })
const PrevisaoSheet = dynamic(() => import('./sheets/PrevisaoSheet'), { ssr: false })

type Page = 'disponivel' | 'patrimonio' | 'investimentos'
const PAGES: Page[] = ['disponivel', 'patrimonio', 'investimentos']
const PAGE_LABELS: Record<Page, string> = { disponivel: 'Disponível', patrimonio: 'Património', investimentos: 'Investimentos' }

type View = 'categorias' | 'historico' | 'calendario' | 'conta' | 'posicao' | 'revisao' | 'correcao'
type SheetKind = 'budget' | 'previsao' | 'definicoes'

const VIEW_TITLES: Record<Exclude<View, 'conta' | 'posicao'>, string> = {
  categorias: 'Análise',
  historico: 'Histórico',
  calendario: 'Calendário',
  revisao: 'Por rever',
  correcao: 'Corrigir decididos',
}

function isPage(p: string | null): p is Page {
  return p === 'disponivel' || p === 'patrimonio' || p === 'investimentos'
}
function isView(v: string | null): v is View {
  return v === 'categorias' || v === 'historico' || v === 'calendario' || v === 'conta' || v === 'posicao' || v === 'revisao' || v === 'correcao'
}
function isSheet(s: string | null): s is SheetKind {
  return s === 'budget' || s === 'previsao' || s === 'definicoes'
}

interface UrlState {
  page: Page; view: View | null; sheet: SheetKind | null; modalOpen: boolean
  detailAccountId: string | null; detailPositionId: string | null
}

function parseUrlState(): UrlState {
  if (typeof window === 'undefined') {
    return { page: 'disponivel', view: null, sheet: null, modalOpen: false, detailAccountId: null, detailPositionId: null }
  }
  const p = new URLSearchParams(location.search)
  const pageRaw = p.get('page')
  const vRaw = p.get('view')
  const sRaw = p.get('sheet')
  return {
    page: isPage(pageRaw) ? pageRaw : 'disponivel',
    view: isView(vRaw) ? vRaw : null,
    sheet: isSheet(sRaw) ? sRaw : null,
    modalOpen: p.get('add') === '1',
    detailAccountId: p.get('acc'),
    detailPositionId: p.get('pos'),
  }
}

function buildUrl(
  page: Page, view: View | null, sheet: SheetKind | null, modalOpen: boolean,
  detailAccountId: string | null, detailPositionId: string | null
): string {
  const params = new URLSearchParams()
  if (page !== 'disponivel') params.set('page', page)
  if (view) params.set('view', view)
  if (sheet) params.set('sheet', sheet)
  if (modalOpen) params.set('add', '1')
  if (view === 'conta' && detailAccountId) params.set('acc', detailAccountId)
  if (view === 'posicao' && detailPositionId) params.set('pos', detailPositionId)
  const qs = params.toString()
  return qs ? `${location.pathname}?${qs}` : location.pathname
}

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const SWIPE_THRESHOLD = 70

// Resultado de persist() quando a gravação falhou (o aviso já foi mostrado).
const FAILED = Symbol('failed')

interface Props {
  userName?: string
  onSignOut: () => void
}

export default function ExpenseTracker({ userName, onSignOut }: Props) {
  const now = new Date()
  const [curY, setCurY] = useState(now.getFullYear())
  const [curM, setCurM] = useState(now.getMonth())
  const [data, setData] = useState<Transaction[]>([])
  const [accs, setAccs] = useState<Account[]>([])
  const [bud, setBud] = useState<BudgetMap>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  // Conta nova (sem linha em app_settings) — mostra o ecrã de boas-vindas.
  const [needsOnboarding, setNeedsOnboarding] = useState(false)
  const [trackedIndices, setTrackedIndices] = useState<TrackedIndex[]>(DEFAULT_TRACKED_INDICES)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [pendingSaves, setPendingSaves] = useState(0)
  const toastIdRef = useRef(0)
  const tempIdRef = useRef(-1) // ids temporários (negativos) das gravações otimistas
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [rateInfo, setRateInfo] = useState<RateInfo>({ rate: 1, date: '', source: 'cached' })
  const [lastCurrency, setLastCurrencyState] = useState<Currency>('EUR')
  // Open Banking: contas e movimentos do banco + decisões (caixa de revisão).
  const [bankReview, setBankReview] = useState<BankReviewData | null>(null)
  const [bankSyncing, setBankSyncing] = useState(false)
  // pares "Não é transferência" (só neste aparelho)
  const [rejectedPairs, setRejectedPairs] = useState<string[]>([])
  const [recurring, setRecurring] = useState<RecurringPayment[]>([])
  const [positions, setPositions] = useState<Position[]>([])
  const [positionHistory, setPositionHistory] = useState<PositionValueRecord[]>([])
  const [assets, setAssets] = useState<Asset[]>([])
  const [assetHistory, setAssetHistory] = useState<AssetValueRecord[]>([])
  const [debts, setDebts] = useState<Debt[]>([])
  const [demoMode, setDemoModeState] = useState(() => isDemoMode())

  // Botão + contextual (ver src/lib/contextualAdd.ts) — estado dos modais que
  // não vivem na URL (abrem/fecham por cima de qualquer página/ecrã) e dos
  // "triggers" que pedem a páginas com formulário próprio (Património,
  // Calendário) para se abrirem a partir de fora.
  const [presetAccountId, setPresetAccountId] = useState<string | null>(null)
  const [positionModalOpen, setPositionModalOpen] = useState(false)
  const [positionModalAccountId, setPositionModalAccountId] = useState<string | null>(null)
  const [investPositionId, setInvestPositionId] = useState<string | null>(null)
  const [patrimonioAddRequest, setPatrimonioAddRequest] = useState<PatrimonioAddRequest>({ kind: 'menu', n: 0 })
  const [calendarioAddTrigger, setCalendarioAddTrigger] = useState(0)

  // Navegação: página atual (Disponível/Património/Investimentos), ecrã de
  // detalhe, sheet aberta e modal rápido, tudo refletido na URL (?page=,
  // ?view=, ?sheet=, ?add=1) via history.pushState — o botão/gesto de voltar
  // do browser e do telemóvel desfaz um passo de cada vez (troca de página
  // incluída), porque cada navegação é um pushState e o fecho usa history.back().
  const [page, setPage] = useState<Page>(() => parseUrlState().page)
  const [view, setView] = useState<View | null>(() => parseUrlState().view)
  const [sheet, setSheet] = useState<SheetKind | null>(() => parseUrlState().sheet)
  const [modalOpen, setModalOpen] = useState<boolean>(() => parseUrlState().modalOpen)
  const [detailAccountId, setDetailAccountId] = useState<string | null>(() => parseUrlState().detailAccountId)
  const [detailPositionId, setDetailPositionId] = useState<string | null>(() => parseUrlState().detailPositionId)
  const canGoBackRef = useRef(false)

  useEffect(() => {
    function onPopState() {
      const s = parseUrlState()
      setPage(s.page)
      setView(s.view)
      setSheet(s.sheet)
      setModalOpen(s.modalOpen)
      setDetailAccountId(s.detailAccountId)
      setDetailPositionId(s.detailPositionId)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  function navigate(next: {
    page?: Page; view?: View | null; sheet?: SheetKind | null; modalOpen?: boolean
    detailAccountId?: string | null; detailPositionId?: string | null
  }) {
    const p = next.page ?? page
    const v = next.view !== undefined ? next.view : view
    const sh = next.sheet !== undefined ? next.sheet : sheet
    const m = next.modalOpen ?? modalOpen
    const acc = next.detailAccountId !== undefined ? next.detailAccountId : detailAccountId
    const pos = next.detailPositionId !== undefined ? next.detailPositionId : detailPositionId
    history.pushState({ p, v, sh, m, acc, pos }, '', buildUrl(p, v, sh, m, acc, pos))
    canGoBackRef.current = true
    setPage(p)
    setView(v)
    setSheet(sh)
    setModalOpen(m)
    setDetailAccountId(acc)
    setDetailPositionId(pos)
  }

  function closeOverlay() {
    if (canGoBackRef.current) window.history.back()
    else navigate({ sheet: null, modalOpen: false, view: null })
  }

  // Swipe horizontal entre páginas em mobile — ignorado quando o gesto começa
  // dentro de um scroller horizontal próprio (ex. os cards de estatísticas),
  // para não roubar esse scroll.
  const swipeStart = useRef<{ x: number; y: number; skip: boolean } | null>(null)

  function handlePageSwipeStart(e: React.PointerEvent) {
    const target = e.target as HTMLElement
    const scroller = target.closest('.stats-scroll') as HTMLElement | null
    const skip = !!(scroller && scroller.scrollWidth > scroller.clientWidth)
    swipeStart.current = { x: e.clientX, y: e.clientY, skip }
  }

  function handlePageSwipeEnd(e: React.PointerEvent) {
    const start = swipeStart.current
    swipeStart.current = null
    if (!start || start.skip) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (Math.abs(dx) < SWIPE_THRESHOLD || Math.abs(dx) < Math.abs(dy)) return
    const idx = PAGES.indexOf(page)
    if (dx < 0 && idx < PAGES.length - 1) navigate({ page: PAGES[idx + 1] })
    if (dx > 0 && idx > 0) navigate({ page: PAGES[idx - 1] })
  }

  // Atalho de teclado "N" para disparar a ação do botão + contextual do
  // ecrã atual — ignorado enquanto se escreve num campo, ou se já houver uma
  // sheet/modal/menu aberto.
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if ((e.key === 'n' || e.key === 'N') && !modalOpen && !sheet && !positionModalOpen && !investPositionId) {
        handleContextualAdd()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, view, sheet, modalOpen, positionModalOpen, investPositionId, detailAccountId, detailPositionId, accs, positions])

  // Carrega tudo de uma vez. Se falhar, mostra um erro com "Tentar
  // novamente" — nunca a app vazia (que pareceria uma conta sem dados).
  function fetchAll() {
    Promise.all([
      loadTransactions(), loadAccounts(), loadBudgets(), loadRecurringPayments(),
      loadPositions(), loadPositionHistory(), loadSettings(), loadTrackedIndices(), getExchangeRate(null),
      loadAssets(), loadAssetHistory(), loadDebts(),
    ])
      .then(async ([txns, accounts, budgets, payments, pos, posHistory, loadedSettings, indices, autoRate, loadedAssets, loadedAssetHistory, loadedDebts]) => {
        const s = loadedSettings ?? DEFAULT_SETTINGS
        const rate = s.manualRate != null ? await getExchangeRate(s.manualRate) : autoRate
        setSettings(s)
        setLastCurrencyState(getLastCurrency())
        setData(txns)
        setAccs(accounts)
        setBud(budgets)
        setRecurring(payments)
        setPositions(pos)
        setPositionHistory(posHistory)
        setAssets(loadedAssets)
        setAssetHistory(loadedAssetHistory)
        setDebts(loadedDebts)
        setTrackedIndices(indices)
        setRateInfo(rate)
        setNeedsOnboarding(!isDemoMode() && loadedSettings === null)
        setLoadError(false)
        refreshBankReview(accounts)
      })
      .catch(err => {
        console.error('Falha ao carregar os dados', err)
        setLoadError(true)
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchAll()
    // só no arranque — fetchAll usa o estado do momento de propósito
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function retryLoad() {
    setLoading(true)
    fetchAll()
  }

  // Erros sobem para o Welcome, que os mostra e mantém o formulário.
  async function handleCompleteOnboarding(newAccounts: Array<Omit<Account, 'id'>>) {
    await completeOnboarding(newAccounts)
    setLoading(true)
    fetchAll()
  }

  function changeMonth(d: number) {
    let m = curM + d, y = curY
    if (m > 11) { m = 0; y++ }
    if (m < 0) { m = 11; y-- }
    setCurM(m)
    setCurY(y)
  }

  const review = useMemo(() => bankReview
    ? buildReview({
      ...bankReview, txns: data, accs, recurring, rate: rateInfo.rate, today: todayStr(),
      holderName: bankReview.holderName, ownRules: bankReview.ownRules, rejectedPairs,
    })
    : null, [bankReview, data, accs, recurring, rateInfo.rate, rejectedPairs])
  const corrections = useMemo(() => bankReview
    ? findCorrections({ ...bankReview, txns: data.filter(t => t.id >= 0), accs, rate: rateInfo.rate })
    : [], [bankReview, data, accs, rateInfo.rate])
  const [correcting, setCorrecting] = useState(false)
  const reviewOutflow = review ? pendingOutflow(review.items, settings.displayCurrency, rateInfo.rate) : 0
  // Saídas do banco ainda sem visto (pendentes e lançadas), por conta: entram
  // no saldo mostrado, não em Ajustar/Atualizar saldo (ver review.ts).
  const pendingByAccount = useMemo(
    () => (review && bankReview ? unreviewedOutflowByAccount(review, bankReview.bankAccounts, todayStr()) : undefined),
    [review, bankReview],
  )
  const bankLastSync = bankReview?.bankAccounts.reduce<string | null>((m, a) => (a.lastSyncedAt && (!m || a.lastSyncedAt > m) ? a.lastSyncedAt : m), null) ?? null
  const canBankSync = !isDemoMode() && !!bankReview?.bankAccounts.some(a => a.connectionId)
  const showReview = !!review && ((bankReview?.bankAccounts.length ?? 0) > 0 || review.items.length > 0)

  const txns = data.filter(t => {
    const d = new Date(t.date + 'T00:00:00')
    return d.getFullYear() === curY && d.getMonth() === curM
  })

  // Botão + contextual: um único sítio decide o que "+" faz em cada página/
  // ecrã (ver src/lib/contextualAdd.ts) — o botão do topo (desktop), o FAB e
  // o seu menu de long-press (mobile) e o atalho "N" chamam isto em vez de
  // terem lógica própria.
  const detailAccount = detailAccountId ? accs.find(a => a.id === detailAccountId) ?? null : null
  const detailPosition = detailPositionId ? positions.find(p => p.id === detailPositionId) ?? null : null
  const addScreen: AddScreen = view === 'conta' ? 'conta'
    : view === 'posicao' ? 'posicao'
    : view === 'categorias' ? 'categorias'
    : view === 'historico' ? 'historico'
    : view === 'calendario' ? 'calendario'
    : page
  const contextualAdd = getContextualAdd({ screen: addScreen, account: detailAccount, position: detailPosition })
  const quickMenuItems = quickMenuExcluding(contextualAdd.action).map(item => ({
    label: item.label,
    onSelect: () => dispatchAddAction(item.action),
  }))

  function dispatchAddAction(action: AddAction) {
    switch (action.kind) {
      case 'quick-txn':
        setPresetAccountId(null)
        navigate({ modalOpen: true })
        break
      case 'quick-txn-preset':
        setPresetAccountId(action.accountId)
        navigate({ modalOpen: true })
        break
      case 'add-account':
      case 'add-asset':
      case 'add-debt':
      case 'add-patrimonio':
        if (page !== 'patrimonio' || view) navigate({ page: 'patrimonio', view: null })
        setPatrimonioAddRequest(r => ({
          kind: action.kind === 'add-account' ? 'account'
            : action.kind === 'add-asset' ? 'asset'
            : action.kind === 'add-debt' ? 'debt'
            : 'menu',
          n: r.n + 1,
        }))
        break
      case 'add-position':
        if (!action.accountId && (page !== 'investimentos' || view)) navigate({ page: 'investimentos', view: null })
        setPositionModalAccountId(action.accountId ?? null)
        setPositionModalOpen(true)
        break
      case 'invest':
        setInvestPositionId(action.positionId)
        break
      case 'add-recurring':
        if (view !== 'calendario') navigate({ view: 'calendario' })
        setCalendarioAddTrigger(x => x + 1)
        break
    }
  }

  function handleContextualAdd() {
    dispatchAddAction(contextualAdd.action)
  }

  function rememberCurrency(currency: Currency) {
    setLastCurrency(currency)
    setLastCurrencyState(currency)
  }

  // ─── Gravações ───────────────────────────────────────────────────────────
  // Todas as escritas passam por persist(): se falharem, aparece um aviso com
  // "Tentar novamente", que repete a mesma operação com o mesmo conteúdo —
  // os formulários limpam-se ao gravar, por isso é aqui que o que foi escrito
  // fica guardado até ser gravado de facto. Nada se perde em silêncio.
  //
  // Ações rápidas (adicionar movimento, marcar como pago) são otimistas: a
  // linha aparece logo com um id temporário negativo e é trocada pela real,
  // ou retirada se a gravação falhar. As restantes só mudam o ecrã depois de
  // gravadas.

  function pushToast(message: string, retry?: () => void) {
    const id = ++toastIdRef.current
    const action = retry ? { label: 'Tentar novamente', run: retry } : undefined
    setToasts(prev => [...prev.slice(-2), { id, message, action }])
  }

  function dismissToast(id: number) {
    setToasts(prev => prev.filter(t => t.id !== id))
  }

  async function persist<T>(failMessage: string, op: () => Promise<T>, retry: () => void): Promise<T | typeof FAILED> {
    setPendingSaves(n => n + 1)
    try {
      return await op()
    } catch (err) {
      console.error(failMessage, err)
      pushToast(failMessage, retry)
      return FAILED
    } finally {
      setPendingSaves(n => n - 1)
    }
  }

  // Um movimento otimista ainda não tem id real — editá-lo/apagá-lo agora
  // não chegaria à BD.
  function isStillSaving(id: number): boolean {
    if (id >= 0) return false
    pushToast('Este movimento ainda está a ser guardado — tenta daqui a um instante.')
    return true
  }

  async function addTxnOptimistic(payload: Omit<Transaction, 'id'>, failMessage = `Não foi possível guardar «${payload.desc}».`) {
    const tempId = tempIdRef.current--
    setData(prev => [{ ...payload, id: tempId }, ...prev])
    const saved = await persist(failMessage, () => addTransaction(payload), () => addTxnOptimistic(payload, failMessage))
    setData(prev => saved === FAILED ? prev.filter(t => t.id !== tempId) : prev.map(t => t.id === tempId ? saved : t))
  }

  async function addTxn(payload: Omit<Transaction, 'id'>, failMessage: string) {
    const t = await persist(failMessage, () => addTransaction(payload), () => addTxn(payload, failMessage))
    if (t === FAILED) return FAILED
    setData(prev => [t, ...prev])
    return t
  }

  // ─── Caixa de revisão (Open Banking) ─────────────────────────────────────
  // Carregada à parte, sem atrasar o resto: se falhar, a app funciona igual
  // e a caixa simplesmente não aparece.
  function refreshBankReview(accounts: Account[] = accs) {
    if (accounts.length === 0) return
    const minStart = accounts.reduce((m, a) => (a.startDate < m ? a.startDate : m), '9999-12-31')
    const since = new Date(new Date(minStart + 'T00:00:00Z').getTime() - 5 * 86400000).toISOString().slice(0, 10)
    loadBankReview(since)
      .then(setBankReview)
      .catch(err => console.error('Falha ao carregar a caixa de revisão', err))
  }

  async function handleAcceptReview(items: AcceptPayload[]) {
    if (items.length === 0) return
    const r = await persist('Não foi possível dar o visto.', () => acceptReviewItems(items), () => handleAcceptReview(items))
    if (r === FAILED) return
    if (r.transactions.length > 0) setData(prev => [...r.transactions, ...prev])
    setBankReview(prev => prev && { ...prev, decisions: [...prev.decisions, ...r.decisions] })
  }

  async function handleIgnoreReview(bankIds: string[], notes: string | null) {
    const r = await persist('Não foi possível ignorar o movimento.', () => ignoreBankTxns(bankIds, notes), () => handleIgnoreReview(bankIds, notes))
    if (r === FAILED) return
    setBankReview(prev => prev && { ...prev, decisions: [...prev.decisions, ...r] })
  }

  async function handleAddOwnRule(rule: Omit<OwnAccountRule, 'id'>): Promise<boolean> {
    try {
      const r = await addOwnRule(rule)
      setBankReview(prev => prev && { ...prev, ownRules: [...prev.ownRules, r] })
      return true
    } catch (err) {
      console.error('Falha ao criar a regra', err)
      return false
    }
  }

  async function handleDeleteOwnRule(id: string): Promise<boolean> {
    try {
      await deleteOwnRule(id)
      setBankReview(prev => prev && { ...prev, ownRules: prev.ownRules.filter(r => r.id !== id) })
      return true
    } catch (err) {
      console.error('Falha ao apagar a regra', err)
      return false
    }
  }

  // Depois de corrigir/desfazer: as transações e a caixa voltam a ser lidas
  // da BD (a correção apaga, cria e repõe linhas numa só operação).
  async function reloadAfterCorrection() {
    try {
      setData(await loadTransactions())
    } catch (err) {
      console.error('Falha ao recarregar as transações', err)
    }
    refreshBankReview()
  }

  async function handleApplyCorrections(items: Correction[]) {
    if (items.length === 0 || correcting) return
    setCorrecting(true)
    const r = await persist('Não foi possível corrigir.', () => applyCorrections(items), () => handleApplyCorrections(items))
    setCorrecting(false)
    if (r === FAILED) return
    pushToast(`${r.length} correç${r.length === 1 ? 'ão feita' : 'ões feitas'}.`)
    await reloadAfterCorrection()
  }

  async function handleUndoCorrection(id: string) {
    if (correcting) return
    setCorrecting(true)
    const r = await persist('Não foi possível desfazer.', () => undoCorrection(id), () => handleUndoCorrection(id))
    setCorrecting(false)
    if (r === FAILED) return
    if (r === 'conflict') {
      pushToast('Não dá para desfazer: já decidiste de novo algum destes movimentos depois da correção.')
      return
    }
    pushToast('Correção desfeita.')
    await reloadAfterCorrection()
  }

  function handleRejectPair(key: string) {
    setRejectedPairs(addRejectedPair(key))
  }

  async function handleSaveHolderName(name: string | null): Promise<boolean> {
    try {
      await saveHolderName(name)
      setBankReview(prev => prev && { ...prev, holderName: name })
      return true
    } catch (err) {
      console.error('Falha ao guardar o nome do titular', err)
      return false
    }
  }

  // A caixa volta a carregar quando a app regressa ao ecrã (no máximo uma
  // vez por minuto): apanha o que os crons trouxeram — incluindo pendentes
  // que passaram a lançados, mudaram de valor ou desapareceram.
  const lastBankRefreshRef = useRef(0)
  useEffect(() => {
    setRejectedPairs(getRejectedPairs())
    function onVisible() {
      if (document.visibilityState !== 'visible' || Date.now() - lastBankRefreshRef.current < 60000) return
      lastBankRefreshRef.current = Date.now()
      refreshBankReview()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
    // refreshBankReview usa as contas do momento de propósito
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accs])

  async function handleUnignoreReview(bankIds: string[]) {
    const r = await persist('Não foi possível desfazer.', () => unignoreBankTxns(bankIds), () => handleUnignoreReview(bankIds))
    if (r === FAILED) return
    setBankReview(prev => prev && { ...prev, decisions: prev.decisions.filter(d => !(d.status === 'ignored' && bankIds.includes(d.bankTransactionId))) })
  }

  // "Atualizar": recolhe já do banco (rota do servidor, com os cabeçalhos
  // PSU) e volta a carregar a caixa.
  async function handleBankSync() {
    if (bankSyncing) return
    setBankSyncing(true)
    try {
      const res = await fetch('/api/bank/sync', { method: 'POST' })
      const s = await res.json().catch(() => null) as { created: number; failed: number; skipped: number; errorCodes: string[] } | null
      if (!res.ok || !s) {
        pushToast('Não foi possível atualizar os movimentos do banco.', handleBankSync)
      } else if (s.failed > 0) {
        pushToast(`Atualização com erros (${s.errorCodes.join(', ')}).`)
      } else if (s.skipped > 0 && s.created === 0) {
        pushToast('Já estava atualizado há menos de 1 minuto.')
      } else {
        pushToast(s.created === 0 ? 'Sem movimentos novos.' : `${s.created} movimento${s.created === 1 ? '' : 's'} novo${s.created === 1 ? '' : 's'}.`)
      }
      refreshBankReview()
    } catch {
      pushToast('Não foi possível atualizar (sem ligação).', handleBankSync)
    } finally {
      setBankSyncing(false)
    }
  }

  function handleAdd(payload: Omit<Transaction, 'id'>) {
    rememberCurrency(payload.currency)
    addTxnOptimistic(payload)
  }

  async function handleDelete(id: number) {
    if (isStillSaving(id)) return
    const r = await persist('Não foi possível apagar o movimento.', () => deleteTransaction(id), () => handleDelete(id))
    if (r === FAILED) return
    setData(prev => prev.filter(t => t.id !== id))
    // Na BD as decisões ligadas a esta transação são apagadas com ela (o
    // movimento do banco volta à caixa) — igual aqui.
    setBankReview(prev => prev && { ...prev, decisions: prev.decisions.filter(d => d.transactionId !== id) })
  }

  // Editar um "Investir" (toPositionId) muda o valor recebido pela posição:
  // o valor atual dela acompanha a diferença, para o ganho/perda não mudar
  // (fica registado no histórico com a data de hoje). A liquidez e o valor
  // investido derivam da transação, por isso atualizam-se sozinhos.
  async function handleEditTxn(id: number, patch: Partial<Omit<Transaction, 'id'>>) {
    if (isStillSaving(id)) return
    const before = data.find(t => t.id === id)
    const r = await persist('Não foi possível guardar as alterações do movimento.', () => updateTransaction(id, patch), () => handleEditTxn(id, patch))
    if (r === FAILED) return
    setData(prev => prev.map(t => t.id === id ? { ...t, ...patch } : t))
    const position = before?.toPositionId ? positions.find(p => p.id === before.toPositionId) : null
    if (before && position && patch.toAmt !== undefined) {
      const delta = round2((patch.toAmt ?? 0) - (before.toAmt ?? before.amt))
      if (Math.abs(delta) >= 0.005) {
        await setPositionValue(position, round2(Math.max(0, position.currentValue + delta)), todayStr(), {}, 'manual')
      }
    }
  }

  async function handleEditAcc(id: string, patch: Partial<Pick<Account, 'startingBalance' | 'startDate' | 'currency' | 'name' | 'type'>>) {
    const r = await persist('Não foi possível guardar as alterações da conta.', () => updateAccount(id, patch), () => handleEditAcc(id, patch))
    if (r === FAILED) return
    setAccs(prev => prev.map(a => a.id === id ? { ...a, ...patch } : a))
  }

  async function handleAddAcc(acc: Omit<Account, 'id'>) {
    const a = await persist(`Não foi possível criar a conta «${acc.name}».`, () => addAccount(acc), () => handleAddAcc(acc))
    if (a === FAILED) return
    setAccs(prev => [...prev, a])
  }

  async function handleDeleteAcc(id: string) {
    const r = await persist('Não foi possível apagar a conta.', () => deleteAccount(id), () => handleDeleteAcc(id))
    if (r === FAILED) return
    setAccs(prev => prev.filter(a => a.id !== id))
    // Mesmo efeito do "on delete set null" — as transações ficam "Sem conta", nunca são apagadas.
    setData(prev => prev.map(t => (t.accountId === id || t.toAccountId === id)
      ? { ...t, accountId: t.accountId === id ? null : t.accountId, toAccountId: t.toAccountId === id ? null : t.toAccountId }
      : t))
    // ...e as posições da conta (e o histórico delas) são apagadas com ela.
    const removed = new Set(positions.filter(p => p.accountId === id).map(p => p.id))
    if (removed.size > 0) {
      setPositions(prev => prev.filter(p => !removed.has(p.id)))
      setPositionHistory(prev => prev.filter(h => !removed.has(h.positionId)))
      setData(prev => prev.map(t => t.toPositionId && removed.has(t.toPositionId) ? { ...t, toPositionId: null } : t))
    }
  }

  function handleOpenAccountDetail(id: string) {
    // substitui a sheet aberta pelo ecrã de detalhe, num único passo de navegação
    navigate({ view: 'conta', sheet: null, detailAccountId: id })
  }

  function handleOpenPositionDetail(id: string) {
    navigate({ view: 'posicao', sheet: null, detailPositionId: id })
  }

  // Um registo por posição e por dia (ver addPositionValueRecord em db.ts) —
  // substitui o que já houver com o mesmo id em vez de duplicar.
  async function recordPositionValue(positionId: string, positionName: string, date: string, value: number, source: 'manual' | 'market') {
    const rec = await persist(
      `Não foi possível registar o valor de «${positionName}» no histórico.`,
      () => addPositionValueRecord({ positionId, date, value, source }),
      () => recordPositionValue(positionId, positionName, date, value, source),
    )
    if (rec === FAILED) return
    setPositionHistory(prev => [...prev.filter(h => h.id !== rec.id), rec])
  }

  async function handleAddPosition(p: Omit<Position, 'id'>) {
    const added = await persist(`Não foi possível criar a posição «${p.name}».`, () => addPosition(p), () => handleAddPosition(p))
    if (added === FAILED) return // o modal continua aberto com o que foi escrito
    setPositions(prev => [...prev, added])
    setPositionModalOpen(false)
    if (added.currentValue !== 0) {
      await recordPositionValue(added.id, added.name, added.lastUpdated, added.currentValue, 'manual')
    }
  }

  async function handleEditPosition(id: string, patch: Partial<Omit<Position, 'id'>>) {
    const r = await persist('Não foi possível guardar as alterações da posição.', () => updatePosition(id, patch), () => handleEditPosition(id, patch))
    if (r === FAILED) return
    setPositions(prev => prev.map(p => p.id === id ? { ...p, ...patch } : p))
  }

  async function handleDeletePosition(id: string) {
    const r = await persist('Não foi possível apagar a posição.', () => deletePosition(id), () => handleDeletePosition(id))
    if (r === FAILED) return
    setPositions(prev => prev.filter(p => p.id !== id))
    setPositionHistory(prev => prev.filter(h => h.positionId !== id))
  }

  // Novo valor de uma posição — nunca reescreve silenciosamente: regista
  // sempre também o valor no histórico, tal como um ajuste de saldo regista
  // sempre uma transação.
  async function setPositionValue(position: Position, newValue: number, date: string, patch: Partial<Omit<Position, 'id'>>, source: 'manual' | 'market') {
    const fullPatch = { ...patch, currentValue: newValue, lastUpdated: date }
    const r = await persist(
      `Não foi possível atualizar o valor de «${position.name}».`,
      () => updatePosition(position.id, fullPatch),
      () => setPositionValue(position, newValue, date, patch, source),
    )
    if (r === FAILED) return
    setPositions(prev => prev.map(p => p.id === position.id ? { ...p, ...fullPatch } : p))
    await recordPositionValue(position.id, position.name, date, newValue, source)
  }

  async function handleUpdatePositionValue(id: string, newValue: number, source: 'manual' | 'market' = 'manual') {
    const position = positions.find(p => p.id === id)
    if (!position) return
    await setPositionValue(position, newValue, todayStr(), { valueSource: source }, source)
  }

  // "Investir": transferência de uma conta bancária/dinheiro para uma posição
  // — debita a origem e aumenta o valor atual da posição pelo mesmo montante
  // (nunca pode aparecer como perda), registando sempre um PositionValueRecord.
  // Cada passo tem a sua própria repetição: se só o 2.º falhar, "Tentar
  // novamente" não volta a criar a transferência.
  async function handleInvest(position: Position, payload: InvestPayload) {
    const t = await addTxn({
      desc: `Investir — ${position.name}`, cat: 'outros', amt: payload.amt, date: payload.date, currency: payload.currency,
      txnType: 'transfer', accountId: payload.originAccountId, toAccountId: position.accountId,
      toAmt: payload.toAmt, toPositionId: position.id,
    }, `Não foi possível registar o investimento em «${position.name}».`)
    if (t === FAILED) return // o modal continua aberto com o que foi escrito
    setInvestPositionId(null)
    const newValue = round2(position.currentValue + payload.toAmt)
    await setPositionValue(position, newValue, payload.date, {}, 'manual')
  }

  // ─── Bens ──────────────────────────────────────────────────────────────
  // Só mudam o ecrã depois de gravados; devolvem true/false para a sheet
  // saber se pode fechar (se falhar, fica aberta com o que foi escrito).

  // Um registo por bem e por dia (ver addAssetValueRecord em db.ts).
  async function recordAssetValue(assetId: string, assetName: string, date: string, value: number) {
    const rec = await persist(
      `Não foi possível registar o valor de «${assetName}» no histórico.`,
      () => addAssetValueRecord({ assetId, date, value }),
      () => recordAssetValue(assetId, assetName, date, value),
    )
    if (rec === FAILED) return
    setAssetHistory(prev => [...prev.filter(h => h.id !== rec.id), rec])
  }

  // Com `purchase`, cria também a transferência da conta para o bem
  // (toAssetId, sem conta de destino) — o saldo da conta desce e o valor
  // passa a estar no bem; não conta como despesa (ver isCountedTxn). Cada
  // passo tem a sua própria repetição: se só a transação falhar, "Tentar
  // novamente" não volta a criar o bem.
  async function handleCreateAsset(a: Omit<Asset, 'id'>, purchase: AssetPurchase | null): Promise<boolean> {
    const added = await persist(`Não foi possível criar o bem «${a.name}».`, () => addAsset(a), () => { handleCreateAsset(a, purchase) })
    if (added === FAILED) return false
    setAssets(prev => [...prev, added])
    if (purchase) {
      const account = accs.find(x => x.id === purchase.accountId)
      await addTxn({
        desc: `Compra — ${added.name}`, cat: 'outros', amt: purchase.amt, date: added.purchaseDate,
        currency: account?.currency ?? added.currency, txnType: 'transfer', accountId: purchase.accountId,
        toAccountId: null, toAmt: purchase.toAmt, toAssetId: added.id,
      }, `Não foi possível registar a compra de «${added.name}» na conta.`)
    }
    await recordAssetValue(added.id, added.name, added.lastUpdated, added.currentValue)
    return true
  }

  // Mudar o valor atual (o patch traz então lastUpdated) regista sempre
  // também o valor no histórico, como nas posições.
  async function handleUpdateAsset(id: string, patch: Partial<Omit<Asset, 'id'>>): Promise<boolean> {
    const r = await persist('Não foi possível guardar as alterações do bem.', () => updateAsset(id, patch), () => { handleUpdateAsset(id, patch) })
    if (r === FAILED) return false
    const asset = assets.find(a => a.id === id)
    setAssets(prev => prev.map(a => a.id === id ? { ...a, ...patch } : a))
    if (patch.currentValue !== undefined && patch.lastUpdated) {
      await recordAssetValue(id, patch.name ?? asset?.name ?? '', patch.lastUpdated, patch.currentValue)
    }
    return true
  }

  // O bem é apagado primeiro (as transações de compra ficam sem ligação, on
  // delete set null) e só depois, se pedido, as transações — assim uma falha
  // a meio nunca deixa um bem sem a compra que o pagou.
  async function handleDeleteAsset(id: string, alsoDeleteTxns: boolean): Promise<boolean> {
    const purchaseIds = data.filter(t => t.toAssetId === id).map(t => t.id)
    const r = await persist('Não foi possível apagar o bem.', () => deleteAsset(id), () => { handleDeleteAsset(id, alsoDeleteTxns) })
    if (r === FAILED) return false
    setAssets(prev => prev.filter(a => a.id !== id))
    setAssetHistory(prev => prev.filter(h => h.assetId !== id))
    // Mesmo efeito do "on delete set null" — a transação de compra fica,
    // só sem ligação ao bem.
    setData(prev => prev.map(t => t.toAssetId === id ? { ...t, toAssetId: null } : t))
    // ...e a dívida associada fica, só sem bem.
    setDebts(prev => prev.map(d => d.assetId === id ? { ...d, assetId: null } : d))
    if (alsoDeleteTxns) {
      for (const txnId of purchaseIds) await handleDelete(txnId)
    }
    return true
  }

  async function handleUpdateBud(cat: string, val: number) {
    const r = await persist(`Não foi possível guardar o orçamento de ${catLabel(cat)}.`, () => updateBudget(cat, val), () => handleUpdateBud(cat, val))
    if (r === FAILED) return
    setBud(prev => ({ ...prev, [cat]: val }))
  }

  // Ajustar o saldo nunca reescreve um número guardado — cria um movimento
  // "ajuste" com a diferença face ao saldo calculado atual, para o histórico
  // da conta mostrar sempre o que realmente aconteceu.
  // "Atualizar saldo" de uma conta manual remunerada (destino de uma regra
  // de conta própria, ex. Revolut RPA): juros a mais, ajuste a menos.
  async function handleUpdateBalance(account: Account, realBalance: number) {
    const current = computeAccountBalance(account, data, positions, rateInfo)
    const t = balanceUpdateTxn(account, current, realBalance, todayStr())
    if (!t) { pushToast('O saldo já bate certo.'); return }
    await addTxn(t, `Não foi possível atualizar o saldo de «${account.name}».`)
  }
  const ruleTargets = new Set((bankReview?.ownRules ?? []).map(r => r.accountId))

  async function handleAdjustBalance(account: Account, newBalance: number) {
    const current = computeAccountBalance(account, data, positions, rateInfo)
    const delta = round2(newBalance - current)
    if (Math.abs(delta) < 0.005) return
    await addTxn({
      desc: 'Ajuste de saldo', cat: 'ajuste', amt: delta, date: todayStr(), currency: account.currency,
      accountId: account.id, txnType: 'adjustment',
    }, `Não foi possível ajustar o saldo de «${account.name}».`)
  }

  function handleQuickSave(payload: Omit<Transaction, 'id'>) {
    rememberCurrency(payload.currency)
    const d = new Date(payload.date + 'T00:00:00')
    setCurY(d.getFullYear())
    setCurM(d.getMonth())
    closeOverlay()
    addTxnOptimistic(payload)
  }

  async function handleAddRecurring(p: Omit<RecurringPayment, 'id'>) {
    const added = await persist(`Não foi possível criar o pagamento «${p.name}».`, () => addRecurringPayment(p), () => handleAddRecurring(p))
    if (added === FAILED) return
    setRecurring(prev => [...prev, added])
  }

  async function handleUpdateRecurring(id: string, patch: Partial<Omit<RecurringPayment, 'id'>>) {
    const r = await persist('Não foi possível guardar as alterações do pagamento.', () => updateRecurringPayment(id, patch), () => handleUpdateRecurring(id, patch))
    if (r === FAILED) return
    setRecurring(prev => prev.map(p => p.id === id ? { ...p, ...patch } : p))
  }

  // Apagar o pagamento da prestação de uma dívida faria as prestações já
  // pagas deixarem de contar (deixam de estar ligadas à dívida) e o valor em
  // dívida voltaria a subir — por isso, antes, fixa-se o valor de hoje como
  // novo ponto de partida da dívida.
  async function handleDeleteRecurring(id: string) {
    const payment = recurring.find(p => p.id === id)
    const debt = payment?.debtId ? debts.find(d => d.id === payment.debtId) : null
    if (debt) {
      const rebased = await rebaseDebt(debt)
      if (!rebased) return
    }
    await deleteRecurringOnly(id)
  }

  async function deleteRecurringOnly(id: string): Promise<boolean> {
    const r = await persist('Não foi possível apagar o pagamento.', () => deleteRecurringPayment(id), () => { deleteRecurringOnly(id) })
    if (r === FAILED) return false
    setRecurring(prev => prev.filter(p => p.id !== id))
    return true
  }

  async function rebaseDebt(debt: Debt): Promise<boolean> {
    const balance = computeDebtStatus(debt, recurring, data, rateInfo).balance
    const patch = { startingAmount: balance, startDate: todayStr() }
    const r = await persist(`Não foi possível atualizar a dívida «${debt.name}».`, () => updateDebt(debt.id, patch), () => { rebaseDebt(debt) })
    if (r === FAILED) return false
    setDebts(prev => prev.map(d => d.id === debt.id ? { ...d, ...patch } : d))
    return true
  }

  // ─── Dívidas ─────────────────────────────────────────────────────────────

  // Pagamento recorrente mensal da prestação, ligado à dívida (debtId) —
  // marcá-lo como pago cria uma despesa com recurringId, que abate à dívida
  // (ver computeDebtStatus).
  async function createDebtRecurring(debt: Debt, req: DebtRecurringRequest) {
    if (debt.monthlyPayment == null) return
    const style = debtRecurringStyle(debt.type)
    await handleAddRecurring({
      name: `Prestação — ${debt.name}`, amt: debt.monthlyPayment, currency: debt.currency,
      cat: style.cat, frequency: 'monthly', day: req.day, month: null, icon: style.icon, color: style.color,
      active: true, defaultAccountId: req.accountId, debtId: debt.id,
    })
  }

  async function handleCreateDebt(d: Omit<Debt, 'id'>, req: DebtRecurringRequest | null): Promise<boolean> {
    const added = await persist(`Não foi possível criar a dívida «${d.name}».`, () => addDebt(d), () => { handleCreateDebt(d, req) })
    if (added === FAILED) return false
    setDebts(prev => [...prev, added])
    if (req) await createDebtRecurring(added, req)
    return true
  }

  // Mudar a prestação ou a moeda atualiza também o pagamento recorrente
  // ligado, para o Calendário e o "Marcar como pago" usarem o valor novo.
  async function handleUpdateDebt(id: string, patch: Partial<Omit<Debt, 'id'>>, req: DebtRecurringRequest | null): Promise<boolean> {
    const r = await persist('Não foi possível guardar as alterações da dívida.', () => updateDebt(id, patch), () => { handleUpdateDebt(id, patch, req) })
    if (r === FAILED) return false
    const before = debts.find(d => d.id === id)
    if (!before) return true
    const updated = { ...before, ...patch }
    setDebts(prev => prev.map(d => d.id === id ? updated : d))
    for (const p of recurring.filter(x => x.debtId === id)) {
      const recPatch: Partial<Omit<RecurringPayment, 'id'>> = {}
      if (updated.monthlyPayment != null && Math.abs(updated.monthlyPayment - p.amt) >= 0.005) recPatch.amt = updated.monthlyPayment
      if (updated.currency !== p.currency) recPatch.currency = updated.currency
      if (Object.keys(recPatch).length > 0) await handleUpdateRecurring(p.id, recPatch)
    }
    if (req) await createDebtRecurring(updated, req)
    return true
  }

  // Sem "Apagar também", o pagamento recorrente fica, só sem ligação à
  // dívida (on delete set null).
  async function handleDeleteDebt(id: string, alsoDeleteRecurring: boolean): Promise<boolean> {
    const linkedIds = recurring.filter(p => p.debtId === id).map(p => p.id)
    const r = await persist('Não foi possível apagar a dívida.', () => deleteDebt(id), () => { handleDeleteDebt(id, alsoDeleteRecurring) })
    if (r === FAILED) return false
    setDebts(prev => prev.filter(d => d.id !== id))
    setRecurring(prev => prev.map(p => p.debtId === id ? { ...p, debtId: null } : p))
    if (alsoDeleteRecurring) {
      for (const recId of linkedIds) await deleteRecurringOnly(recId)
    }
    return true
  }

  function handleMarkPaid(payment: RecurringPayment, dueDate: string) {
    // já marcado (incluindo um otimista ainda a gravar) — evita duplicar com duplo clique
    if (isPaid(payment, dueDate, data)) return
    addTxnOptimistic({
      desc: payment.name, cat: payment.cat, amt: -payment.amt, date: dueDate,
      currency: payment.currency, recurringId: payment.id,
      accountId: payment.defaultAccountId ?? null, txnType: 'expense',
    }, `Não foi possível marcar «${payment.name}» como pago.`)
  }

  // Definições: otimistas — mudam logo no ecrã e voltam atrás se a gravação
  // falhar (a não ser que entretanto já tenham mudado outra vez).
  function updateSettings(patch: Partial<AppSettings>) {
    const prev = settings
    const next = { ...prev, ...patch }
    setSettings(next)
    persist('Não foi possível guardar as definições.', () => saveSettings(next), () => updateSettings(patch)).then(r => {
      if (r === FAILED) setSettings(cur => (cur === next ? prev : cur))
    })
  }

  function handleSetDisplayCurrency(c: Currency) {
    updateSettings({ displayCurrency: c })
  }

  function handleToggleDisplayCurrency() {
    handleSetDisplayCurrency(settings.displayCurrency === 'EUR' ? 'CHF' : 'EUR')
  }

  function handleSetBudgetCurrency(c: Currency) {
    updateSettings({ budgetCurrency: c })
  }

  function handleSetManualRate(rate: number | null) {
    updateSettings({ manualRate: rate })
    getExchangeRate(rate).then(setRateInfo)
  }

  function handleSetOverallBudget(v: number | null) {
    updateSettings({ overallBudget: v })
  }

  function handleSetDemoMode(v: boolean) {
    setDemoOverride(v)
    setDemoModeState(v)
    window.location.reload() // troca de fonte de dados — recarrega tudo de raiz
  }

  if (loading) return <div className="loading" aria-busy="true"><div className="loading-spinner" /></div>
  if (loadError) {
    return (
      <div className="load-error" role="alert">
        <p>Não foi possível carregar os teus dados. Verifica a ligação e tenta novamente.</p>
        <button className="load-error-btn" onClick={retryLoad}>Tentar novamente</button>
      </div>
    )
  }
  if (needsOnboarding) return <Welcome name={userName} onComplete={handleCompleteOnboarding} onSignOut={onSignOut} />

  return (
    <div className="et">
      {!view && (
        <>
          <div className="home-top">
            <div className="ctoggle page-tabs" style={{ marginBottom: 0, marginLeft: 0, display: 'flex', flex: 1, maxWidth: 320 }}>
              {PAGES.map(pg => (
                <button key={pg} className={page === pg ? 'on' : ''} style={{ flex: 1 }} onClick={() => navigate({ page: pg })}>
                  {PAGE_LABELS[pg]}
                </button>
              ))}
            </div>
            <div className="home-top-right">
              <button className="desktop-currency-btn" onClick={handleToggleDisplayCurrency}>
                {settings.displayCurrency === 'EUR' ? '€ EUR' : 'CHF'} <ArrowLeftRight size={16} className="inline-icon" style={{ opacity: 0.5 }} aria-hidden="true" /> {settings.displayCurrency === 'EUR' ? 'CHF' : '€ EUR'}
              </button>
              <button className="desktop-add-btn" onClick={handleContextualAdd}>
                <Plus size={16} /> {contextualAdd.label}
              </button>
              <button className="gear-btn" onClick={() => navigate({ sheet: 'definicoes' })} aria-label="Definições">
                <Settings size={20} />
              </button>
            </div>
          </div>

          <div onPointerDown={handlePageSwipeStart} onPointerUp={handlePageSwipeEnd}>
            {page === 'disponivel' && (
              <Disponivel
                accs={accs}
                allData={data}
                txns={txns}
                recurring={recurring}
                curY={curY}
                curM={curM}
                onChangeMonth={changeMonth}
                displayCurrency={settings.displayCurrency}
                onToggleDisplayCurrency={handleToggleDisplayCurrency}
                rateInfo={rateInfo}
                onOpenView={v => navigate({ view: v })}
                onOpenSheet={s => navigate({ sheet: s })}
                onOpenPatrimonio={() => navigate({ page: 'patrimonio' })}
                onMarkPaid={handleMarkPaid}
                pendingByAccount={pendingByAccount}
                reviewSlot={showReview && review ? (
                  <ReviewCard
                    count={review.items.length} outflow={reviewOutflow} currency={settings.displayCurrency}
                    lastSyncedAt={bankLastSync} canSync={canBankSync} syncing={bankSyncing}
                    onOpen={() => navigate({ view: 'revisao' })} onSync={handleBankSync}
                  />
                ) : null}
              />
            )}
            {page === 'patrimonio' && (
              <Patrimonio
                accs={accs} allTxns={data} positions={positions} displayCurrency={settings.displayCurrency} rateInfo={rateInfo}
                onOpenDetail={handleOpenAccountDetail} onAddAcc={handleAddAcc} addRequest={patrimonioAddRequest}
                assets={assets} assetHistory={assetHistory} positionHistory={positionHistory}
                onCreateAsset={handleCreateAsset} onUpdateAsset={handleUpdateAsset} onDeleteAsset={handleDeleteAsset}
                debts={debts} recurring={recurring}
                onCreateDebt={handleCreateDebt} onUpdateDebt={handleUpdateDebt} onDeleteDebt={handleDeleteDebt}
                pendingByAccount={pendingByAccount}
              />
            )}
            {page === 'investimentos' && (
              <Investimentos
                accs={accs} positions={positions} positionHistory={positionHistory} allTxns={data}
                displayCurrency={settings.displayCurrency} rateInfo={rateInfo} trackedIndices={trackedIndices}
                onOpenPosition={handleOpenPositionDetail}
              />
            )}
          </div>
        </>
      )}

      {view === 'categorias' && (
        <Categorias
          allTxns={data} curY={curY} curM={curM} displayCurrency={settings.displayCurrency} rateInfo={rateInfo} onBack={closeOverlay}
          addLabel={contextualAdd.label} onAdd={handleContextualAdd}
        />
      )}

      {view === 'conta' && detailAccountId && accs.find(a => a.id === detailAccountId) && (
        <ContaDetalhe
          account={accs.find(a => a.id === detailAccountId)!}
          allTxns={data}
          accs={accs}
          positions={positions}
          assets={assets}
          displayCurrency={settings.displayCurrency}
          rateInfo={rateInfo}
          onBack={closeOverlay}
          onAdjustBalance={handleAdjustBalance}
          onUpdateBalance={ruleTargets.has(detailAccountId) && accs.find(a => a.id === detailAccountId)!.type !== 'invest' ? handleUpdateBalance : undefined}
          onEditAcc={handleEditAcc}
          onDeleteAcc={handleDeleteAcc}
          onDeleteTxn={handleDelete}
          addLabel={contextualAdd.label} onAdd={handleContextualAdd}
          pending={pendingByAccount?.get(detailAccountId) ?? 0}
        />
      )}

      {view === 'posicao' && detailPosition && accs.find(a => a.id === detailPosition.accountId) && (
        <PosicaoDetalhe
          position={detailPosition}
          account={accs.find(a => a.id === detailPosition.accountId)!}
          allTxns={data}
          history={positionHistory.filter(h => h.positionId === detailPosition.id)}
          rateInfo={rateInfo}
          onBack={closeOverlay}
          onInvest={() => setInvestPositionId(detailPosition.id)}
          onUpdateValue={handleUpdatePositionValue}
          onEditPosition={handleEditPosition}
          onDeletePosition={handleDeletePosition}
        />
      )}

      {view === 'revisao' && (
        <>
          <BackHeader title={VIEW_TITLES.revisao} onBack={closeOverlay} />
          {review ? (
            <Revisao
              review={review} accs={accs} rateInfo={rateInfo} displayCurrency={settings.displayCurrency}
              canSync={canBankSync} syncing={bankSyncing} lastSyncedAt={bankLastSync} onSync={handleBankSync}
              onAccept={handleAcceptReview} onIgnore={handleIgnoreReview} onUnignore={handleUnignoreReview}
              onRejectPair={handleRejectPair}
              correctionsCount={corrections.length}
              correctionsDone={bankReview?.corrections.filter(c => !c.undoneAt).length ?? 0}
              onOpenCorrections={() => navigate({ view: 'correcao' })}
            />
          ) : (
            <ListLoading />
          )}
        </>
      )}

      {view === 'correcao' && (
        <>
          <BackHeader title={VIEW_TITLES.correcao} onBack={closeOverlay} />
          {bankReview ? (
            <Correcao
              corrections={corrections} history={bankReview.corrections} busy={correcting}
              onApply={handleApplyCorrections} onUndo={handleUndoCorrection}
            />
          ) : (
            <ListLoading />
          )}
        </>
      )}

      {(view === 'historico' || view === 'calendario') && (
        <>
          <BackHeader title={VIEW_TITLES[view]} onBack={closeOverlay} />
          {view === 'historico' && (
            <Historico
              txns={txns} accs={accs} assets={assets} positions={positions} rateInfo={rateInfo}
              onAdd={handleAdd} onEdit={handleEditTxn} onDelete={handleDelete} lastCurrency={lastCurrency}
            />
          )}
          {view === 'calendario' && (
            <Calendario
              payments={recurring}
              allTxns={data}
              accs={accs}
              curY={curY}
              curM={curM}
              displayCurrency={settings.displayCurrency}
              rateInfo={rateInfo}
              onAdd={handleAddRecurring}
              onUpdate={handleUpdateRecurring}
              onDelete={handleDeleteRecurring}
              onMarkPaid={handleMarkPaid}
              addTrigger={calendarioAddTrigger}
            />
          )}
        </>
      )}

      {sheet === 'definicoes' && (
        <DefinicoesSheet
          settings={settings}
          rateInfo={rateInfo}
          demoMode={demoMode}
          accs={accs}
          holderName={bankReview?.holderName ?? null}
          onSaveHolderName={handleSaveHolderName}
          ownRules={bankReview?.ownRules ?? []}
          onAddOwnRule={handleAddOwnRule}
          onDeleteOwnRule={handleDeleteOwnRule}
          onSetDisplayCurrency={handleSetDisplayCurrency}
          onSetBudgetCurrency={handleSetBudgetCurrency}
          onSetManualRate={handleSetManualRate}
          onSetDemoMode={handleSetDemoMode}
          onOpenBudget={() => navigate({ sheet: 'budget' })}
          onClose={closeOverlay}
          onSignOut={onSignOut}
        />
      )}
      {sheet === 'budget' && (
        <BudgetSheet
          txns={txns} bud={bud} onUpdateBud={handleUpdateBud} budgetCurrency={settings.budgetCurrency} rateInfo={rateInfo}
          overallBudget={settings.overallBudget} onSetOverallBudget={handleSetOverallBudget}
          onClose={closeOverlay}
        />
      )}
      {sheet === 'previsao' && (
        <PrevisaoSheet txns={txns} curY={curY} curM={curM} displayCurrency={settings.displayCurrency} rateInfo={rateInfo} onClose={closeOverlay} />
      )}

      <QuickModal
        isOpen={modalOpen}
        onClose={closeOverlay}
        onSave={handleQuickSave}
        lastCurrency={lastCurrency}
        accs={accs}
        allTxns={data}
        positions={positions}
        rateInfo={rateInfo}
        initialAccountId={presetAccountId}
        pendingByAccount={pendingByAccount}
      />

      {positionModalOpen && (
        <PositionModal
          accs={accs}
          accountId={positionModalAccountId}
          onClose={() => setPositionModalOpen(false)}
          onSave={handleAddPosition}
        />
      )}

      {investPositionId && positions.find(p => p.id === investPositionId) && (
        <InvestModal
          position={positions.find(p => p.id === investPositionId)!}
          accs={accs}
          allTxns={data}
          positions={positions}
          rateInfo={rateInfo}
          onClose={() => setInvestPositionId(null)}
          onSave={payload => handleInvest(positions.find(p => p.id === investPositionId)!, payload)}
        />
      )}

      <Fab label={contextualAdd.label} onPress={handleContextualAdd} menuItems={quickMenuItems} />

      {pendingSaves > 0 && <div className="save-indicator ds-scope" role="status" aria-label="A guardar…" />}
      <Toasts items={toasts} onDismiss={dismissToast} />
    </div>
  )
}
