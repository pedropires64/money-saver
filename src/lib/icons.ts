import {
  Cloud, House, Smartphone, Music, Tv, Dumbbell, Car, Shield, Wifi, Zap,
  CreditCard, Droplet, Flame, Briefcase, ShoppingCart, Heart, Plane,
  Gamepad2, PawPrint, Wrench, type LucideIcon,
} from 'lucide-react'

// ~20 ícones genéricos para pagamentos recorrentes (subscrições, casa, seguros, etc.)
export const PAYMENT_ICONS: Record<string, LucideIcon> = {
  cloud: Cloud,
  home: House,
  smartphone: Smartphone,
  music: Music,
  tv: Tv,
  dumbbell: Dumbbell,
  car: Car,
  shield: Shield,
  wifi: Wifi,
  zap: Zap,
  'credit-card': CreditCard,
  droplet: Droplet,
  flame: Flame,
  briefcase: Briefcase,
  'shopping-cart': ShoppingCart,
  heart: Heart,
  plane: Plane,
  gamepad: Gamepad2,
  paw: PawPrint,
  wrench: Wrench,
}

export const PAYMENT_ICON_KEYS = Object.keys(PAYMENT_ICONS)

export function getPaymentIcon(key: string): LucideIcon {
  return PAYMENT_ICONS[key] || PAYMENT_ICONS.wrench
}
