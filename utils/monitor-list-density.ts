export function relativeAge(value: unknown, now = Date.now()): string {
  if (!value) return '—'
  const time = new Date(String(value)).getTime()
  if (!Number.isFinite(time)) return '—'
  const seconds = Math.max(0, Math.floor((now - time) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

export function uptimeTone(value: number | null | undefined) {
  if (typeof value !== 'number') return 'text-secondary'
  if (value >= 99) return 'text-green-600 dark:text-green-400'
  if (value >= 95) return 'text-yellow-600 dark:text-yellow-400'
  if (value >= 90) return 'text-orange-600 dark:text-orange-400'
  return 'text-red-600 dark:text-red-400'
}
