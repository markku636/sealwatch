/**
 * 狀態頁事件歷史依月分頁（P9-U12，參考 UptimeRobot 依月瀏覽過去事件）。
 * 月份一律以 UTC 計，格式 `YYYY-MM`；伺服器與頁面共用，網址參數也用同一格式。
 */
export interface MonthRange { month: string; start: Date; end: Date }

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/

export function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

/** 合法的 `YYYY-MM`（1970–9999）回傳 UTC 起訖；其他回 null。 */
export function parseMonth(value: unknown): MonthRange | null {
  const match = typeof value === 'string' ? MONTH.exec(value) : null
  if (!match) return null
  const year = Number(match[1]), month = Number(match[2])
  if (year < 1970) return null
  return { month: value as string, start: new Date(Date.UTC(year, month - 1, 1)), end: new Date(Date.UTC(year, month, 1)) }
}

export function shiftMonth(month: string, delta: number): string {
  const range = parseMonth(month)
  if (!range) return month
  return monthKey(new Date(Date.UTC(range.start.getUTCFullYear(), range.start.getUTCMonth() + delta, 1)))
}

/** 有事件的月份（新到舊）中，前一個／後一個有事件的月份；沒有就 null。 */
export function neighbourMonths(month: string, monthsWithIncidents: string[]): { older: string | null; newer: string | null } {
  const sorted = [...new Set(monthsWithIncidents)].filter(m => parseMonth(m)).sort()
  return {
    older: [...sorted].reverse().find(m => m < month) ?? null,
    newer: sorted.find(m => m > month) ?? null,
  }
}
