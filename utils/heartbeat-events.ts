export type HeartbeatEventFilter = 'all' | 'down' | 'maintenance' | 'up'

export interface HeartbeatEvent {
  status: number
  msg?: string | null
  checkCode?: string | null
  time?: any
  important?: boolean
  [key: string]: unknown
}

export function filterHeartbeatEvents(events: HeartbeatEvent[], filter: HeartbeatEventFilter, query: string): HeartbeatEvent[] {
  const needle = query.trim().toLowerCase()
  return events.filter(event => {
    if (filter === 'down' && event.status !== 0) return false
    if (filter === 'maintenance' && event.status !== 3) return false
    if (filter === 'up' && event.status !== 1) return false
    if (!needle) return true
    return [event.msg, event.checkCode].some(value => String(value || '').toLowerCase().includes(needle))
  })
}

export function summarizeHeartbeatEvents(events: HeartbeatEvent[]) {
  const down = events.filter(event => event.status === 0)
  const last = down.reduce<Date | null>((latest, event) => {
    const value = event.time ? new Date(event.time) : null
    if (!value || Number.isNaN(value.getTime())) return latest
    return !latest || value > latest ? value : latest
  }, null)
  return {
    downCount: down.length,
    maintenanceCount: events.filter(event => event.status === 3).length,
    lastDownAt: last ? last.toISOString().slice(0, 19).replace('T', ' ') : null,
  }
}
