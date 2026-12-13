import { Currency } from '@/lib/types'
import { catLabel } from '@/lib/constants'
import { categoryIcon } from '@/lib/iconMap'
import { SpecIcon } from '@/components/ui/IconBox'
import { CategoryRow } from '@/lib/categoryRows'
import Money from '@/components/Money'

interface Props {
  rows: CategoryRow[]
  currency: Currency
  // 'card': lista com fundo próprio (ecrã Categorias); 'plain': sem fundo,
  // para ir dentro de outro cartão (cartão "Categorias" do ecrã principal).
  variant?: 'card' | 'plain'
}

// Lista "Despesas/Receitas por categoria" — mesma ordem, cores (ícone no tom
// da categoria, ver palette.ts), % e valor
// onde quer que apareça.
export default function CategoryList({ rows, currency, variant = 'card' }: Props) {
  return (
    <div className={`catlist${variant === 'plain' ? ' catlist--plain' : ''}`}>
      {rows.map(r => (
        <div className="catlist-row" key={r.k}>
          <SpecIcon spec={categoryIcon(r.k)} compact />
          <span className="catlist-name">{catLabel(r.k)}</span>
          <span className="catlist-pct">{Math.round(r.pct)}%</span>
          <span className="catlist-val"><Money amount={r.v} currency={currency} /></span>
        </div>
      ))}
    </div>
  )
}
