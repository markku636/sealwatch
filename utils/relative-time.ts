/**
 * 依目前語系顯示「幾分鐘前」（取代 dayjs 的 fromNow：它固定是英文，且改語系要動全域 dayjs.locale）。
 * 用瀏覽器內建 Intl.RelativeTimeFormat，不必多載語系檔。
 */
const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 31_536_000], ['month', 2_592_000], ['week', 604_800], ['day', 86_400], ['hour', 3_600], ['minute', 60], ['second', 1],
]

export function relativeTimeFrom(value: string | number | Date | null | undefined, locale = 'en', now = Date.now()): string {
  if (value == null || value === '') return ''
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime()
  if (!Number.isFinite(time)) return ''
  const seconds = Math.round((time - now) / 1000)
  let format: Intl.RelativeTimeFormat
  try { format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }) } catch { format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' }) }
  if (Math.abs(seconds) < 45) return format.format(0, 'second')
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit)
  }
  return format.format(seconds, 'second')
}
