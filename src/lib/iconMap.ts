import {
  Briefcase, Gift, ShoppingBag, Handshake, ShoppingBasket, Coffee, UtensilsCrossed,
  Fuel, PartyPopper, Cigarette, Smartphone, House, Shield, Package,
  Landmark, Banknote, TrendingUp, HandCoins, Car, CarFront, Building2, CreditCard,
  ArrowLeftRight, SlidersHorizontal, Watch, PiggyBank, type LucideIcon,
} from 'lucide-react'
import { Account, Asset, AssetType, DebtType, Transaction } from './types'
import { CC } from './constants'
import { ToneKey, categoryTone } from './palette'

// Mapeamento central → ícone de linha (lucide-react) + cor.
// Tudo o que é ícone de categoria, tipo de conta, tipo de bem ou tipo de
// dívida passa por aqui (mostrado com ui/IconBox). `tone`: tom da paleta
// (só categorias); sem tom o contentor é neutro (contas, bens, dívidas,
// transferências e ajustes). `color` fica para compatibilidade.

export interface IconSpec { icon: LucideIcon; color: string; tone?: ToneKey }

const NEUTRAL = '#637074'

// Categorias — cobre todas as chaves em CATS (constants.ts); a cor é a da categoria.
const CATEGORY_ICON: Record<string, LucideIcon> = {
  salário: Briefcase,
  ajudas: Gift,
  juros: PiggyBank,
  ecom: ShoppingBag,
  splitwise: Handshake,
  comida: ShoppingBasket,
  cafés: Coffee,
  jantares: UtensilsCrossed,
  combustível: Fuel,
  saídas: PartyPopper,
  tabaco: Cigarette,
  subscrições: Smartphone,
  casa: House,
  seguros: Shield,
  outros: Package,
}

export function categoryIcon(cat: string): IconSpec {
  return { icon: CATEGORY_ICON[cat] ?? Package, color: CC[cat] ?? NEUTRAL, tone: categoryTone(cat, CC[cat]) }
}

const ACCOUNT_TYPE_ICON: Record<Account['type'], IconSpec> = {
  bank: { icon: Landmark, color: '#378ADD' },
  cash: { icon: Banknote, color: '#1D9E75' },
  invest: { icon: TrendingUp, color: NEUTRAL },
  receive: { icon: HandCoins, color: '#637074' },
}

export function accountTypeIcon(type: Account['type']): IconSpec {
  return ACCOUNT_TYPE_ICON[type] ?? ACCOUNT_TYPE_ICON.bank
}

const ASSET_TYPE_ICON: Record<AssetType, IconSpec> = {
  property: { icon: House, color: '#D4537E' },
  vehicle: { icon: Car, color: '#378ADD' },
  watch: { icon: Watch, color: NEUTRAL },
  other: { icon: Package, color: NEUTRAL },
}

export function assetTypeIcon(type: AssetType): IconSpec {
  return ASSET_TYPE_ICON[type] ?? ASSET_TYPE_ICON.other
}

const DEBT_TYPE_ICON: Record<DebtType, IconSpec> = {
  mortgage: { icon: Building2, color: '#E24B4A' },
  car_loan: { icon: CarFront, color: '#E24B4A' },
  other: { icon: CreditCard, color: '#E24B4A' },
}

export function debtTypeIcon(type: DebtType): IconSpec {
  return DEBT_TYPE_ICON[type] ?? DEBT_TYPE_ICON.other
}

// Movimentos que não são despesa/receita (cor neutra, como o valor).
export const TRANSFER_ICON: IconSpec = { icon: ArrowLeftRight, color: NEUTRAL }
export const ADJUSTMENT_ICON: IconSpec = { icon: SlidersHorizontal, color: NEUTRAL }

// Ícone de uma transação na lista: compra de bem → tipo do bem;
// transferência/ajuste → neutro; despesa/receita → categoria.
export function txnIcon(t: Transaction, asset?: Asset | null): IconSpec {
  if (t.txnType === 'transfer') return asset ? assetTypeIcon(asset.type) : TRANSFER_ICON
  if (t.txnType === 'adjustment') return ADJUSTMENT_ICON
  return categoryIcon(t.cat)
}
