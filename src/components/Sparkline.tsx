interface Point { date: string; value: number }

interface Props {
  points: Point[]   // por ordem de data
  height?: number
  label: string     // descrição para leitores de ecrã
}

// Pequeno gráfico de linha em SVG (sem biblioteca) — evolução de um valor
// ao longo do tempo. O eixo X é proporcional às datas (não aos índices),
// para meses sem registo não ficarem "colados". Usa as cores do tema via
// currentColor/variáveis CSS, por isso funciona em claro e escuro.
export default function Sparkline({ points, height = 64, label }: Props) {
  if (points.length < 2) return null
  const W = 300
  const H = height
  const PAD = 4
  const times = points.map(p => new Date(p.date + 'T00:00:00').getTime())
  const t0 = times[0], t1 = times[times.length - 1]
  const values = points.map(p => p.value)
  let min = Math.min(...values), max = Math.max(...values)
  if (min === max) { min -= 1; max += 1 }
  const x = (t: number) => t1 === t0 ? W / 2 : ((t - t0) / (t1 - t0)) * W
  const y = (v: number) => PAD + (1 - (v - min) / (max - min)) * (H - PAD * 2)
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(times[i]).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')
  const area = `${line} L${x(t1).toFixed(1)},${H} L${x(t0).toFixed(1)},${H} Z`

  return (
    <svg className="sparkline" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label} style={{ height }}>
      <path d={area} className="sparkline-area" />
      <path d={line} className="sparkline-line" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
