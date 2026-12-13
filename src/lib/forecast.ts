import { Transaction, Currency, RateInfo } from './types'
import { convert } from './currency'
import { daysInMonth } from './recurring'
import { isCountedTxn } from './balance'

export interface MonthForecast {
  daysTotal: number
  daysElapsed: number
  spentSoFar: number     // já convertido para displayCurrency
  dailyAvg: number         // spentSoFar / daysElapsed
  forecast: number          // projeção para o mês inteiro
  series: number[]           // gasto acumulado real, index 0 = dia 1 (length = daysElapsed)
}

// Partilhado entre Home (card "Previsão") e a sheet "Previsão do mês" — garante
// que os dois mostram sempre o mesmo número.
export function computeMonthForecast(
  txns: Transaction[], curY: number, curM: number, displayCurrency: Currency, rateInfo: RateInfo
): MonthForecast {
  const now = new Date()
  const isPastMonth = curY < now.getFullYear() || (curY === now.getFullYear() && curM < now.getMonth())
  const isFutureMonth = curY > now.getFullYear() || (curY === now.getFullYear() && curM > now.getMonth())
  const daysTotal = daysInMonth(curY, curM + 1)
  const daysElapsed = isPastMonth ? daysTotal : isFutureMonth ? 0 : now.getDate()

  const series: number[] = []
  let running = 0
  for (let d = 1; d <= daysElapsed; d++) {
    const dayTotal = Math.abs(
      txns.filter(t => isCountedTxn(t) && new Date(t.date + 'T00:00:00').getDate() === d && t.amt < 0)
        .reduce((s, t) => s + convert(t.amt, t.currency, displayCurrency, rateInfo.rate), 0)
    )
    running += dayTotal
    series.push(running)
  }

  const spentSoFar = series.length ? series[series.length - 1] : 0
  const dailyAvg = daysElapsed > 0 ? spentSoFar / daysElapsed : 0
  const forecast = dailyAvg * daysTotal

  return { daysTotal, daysElapsed, spentSoFar, dailyAvg, forecast, series }
}
