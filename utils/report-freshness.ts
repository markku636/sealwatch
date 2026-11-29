export interface ReportFreshness {
  text: string
  tone: string
  minutes: number | null
}

export function reportFreshness(value: unknown, now: number | null = Date.now(), status?: string | null): ReportFreshness {
  if (!value) return {text:'—', tone:'text-secondary', minutes:null}
  if (now === null) return {text:String(value).slice(0, 16).replace('T', ' '), tone:'text-secondary', minutes:null}
  const time = new Date(String(value)).getTime()
  if (!Number.isFinite(time)) return {text:'—', tone:'text-secondary', minutes:null}
  const minutes = Math.max(0, Math.floor((now - time) / 60000))
  const text = minutes < 5 ? (minutes < 1 ? 'just now' : `${minutes}m ago`)
    : minutes < 60 ? `${minutes}m ago`
    : minutes < 1440 ? `${Math.floor(minutes / 60)}h ago`
    : `${Math.floor(minutes / 1440)}d ago`
  // The API already knows whether a monitor is overdue; respect it instead of
  // guessing from elapsed time (which mislabels long-interval checks as stale).
  if (status === 'stale') return {text, tone:'text-red-600 dark:text-red-400', minutes}
  if (status === 'paused' || status === 'pending') return {text, tone:'text-secondary', minutes}
  if (status === 'up' || status === 'down' || status === 'maintenance') return {text, tone:'text-green-600 dark:text-green-400', minutes}
  if (minutes < 5) return {text, tone:'text-green-600 dark:text-green-400', minutes}
  if (minutes <= 30) return {text, tone:'text-yellow-600 dark:text-yellow-400', minutes}
  return {text, tone:'text-red-600 dark:text-red-400', minutes}
}

export function freshnessSortValue(value: unknown) {
  if (!value) return 0
  const time = new Date(String(value)).getTime()
  return Number.isFinite(time) ? time : 0
}
