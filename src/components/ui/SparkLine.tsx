import { useId } from 'react'

// Mini-gráfico (sparkline) em SVG com área em gradiente. A cor segue o sinal
// da variação: verde a subir, vermelho a descer, cinzento estável. Por omissão
// a variação é a do primeiro ao último ponto; passa `change` (a mesma do chip
// ao lado) para a cor bater sempre com o chip. Cada instância tem um id de gradiente próprio (useId).
// Com 0 pontos não desenha nada; com 1 ponto desenha uma linha plana.
interface Props {
  values: number[]
  height?: number
  label: string
  change?: number | null
}

const W = 100

export default function SparkLine({ values, height = 36, label, change }: Props) {
  const id = useId().replace(/:/g, '')
  if (values.length === 0) return <svg className="ds-spark ds-spark--flat" viewBox={`0 0 ${W} ${height}`} style={{ height }} role="img" aria-label={`${label}: sem dados`} />

  const pts = values.length === 1 ? [values[0], values[0]] : values
  const first = pts[0], last = pts[pts.length - 1]
  const delta = change ?? (last - first)
  const kind = Math.abs(delta) < 1e-9 || !Number.isFinite(delta) ? 'flat' : delta > 0 ? 'pos' : 'neg'
  let min = Math.min(...pts), max = Math.max(...pts)
  if (min === max) { min -= 1; max += 1 }
  const pad = 2
  const x = (i: number) => (i / (pts.length - 1)) * W
  const y = (v: number) => pad + (1 - (v - min) / (max - min)) * (height - pad * 2)
  const line = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(v).toFixed(2)}`).join('')
  const area = `${line}L${W},${height}L0,${height}Z`

  return (
    <svg className={`ds-spark ds-spark--${kind}`} viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" style={{ height }} role="img" aria-label={label}>
      <defs>
        <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#spark-${id})`} />
      <path d={line} className="ds-spark-line" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
