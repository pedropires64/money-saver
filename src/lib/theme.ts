// Chart.js desenha em <canvas> e não lê custom properties do CSS diretamente — este
// helper resolve um token (--color-accent, --ds-label, etc.) para a cor real já
// aplicada no DOM ("rgb(…)"), para os gráficos usarem os mesmos tokens que o resto
// da app. Resolve através de um elemento (e não do texto da variável), porque os
// tokens usam light-dark() e apontam uns para os outros.
export function getCssVar(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  return resolveCssColor(document.body, name, fallback)
}

// Cor de um token já resolvida no sítio onde é usada (ex. "rgb(227, 203, 160)").
// Os tokens do design system (--ds-*) vivem no ecrã (.ds-scope), não na raiz,
// e usam light-dark(): o canvas do Chart.js não entende nenhum dos dois.
export function resolveCssColor(el: Element | null, varName: string, fallback: string): string {
  if (!el || typeof window === 'undefined') return fallback
  const probe = document.createElement('span')
  probe.style.color = `var(${varName})`
  probe.style.display = 'none'
  el.appendChild(probe)
  const c = getComputedStyle(probe).color
  probe.remove()
  return c || fallback
}

// A mesma cor com transparência (aceita "rgb(r, g, b)" ou "rgba(...)").
export function withAlpha(rgb: string, alpha: number): string {
  const m = rgb.match(/[\d.]+/g)
  if (!m || m.length < 3) return rgb
  return `rgba(${m[0]}, ${m[1]}, ${m[2]}, ${alpha})`
}
