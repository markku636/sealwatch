export type ReportSortKey = 'uptimeValue' | 'downtimeMinutes' | 'checksUp' | 'coverageValue' | 'name' | 'compareUptimeValue' | 'uptimeDelta' | 'lastCheckedAt' | 'avgPing' | 'pingDelta' | 'errorBudgetMinutes'
export type ReportSortDirection = 'asc' | 'desc'

export interface ReportRow {
  id: number
  name: string
  uptimeValue: number | null
  downtimeMinutes: number | null
  checksUp: number | null
  checksTotal: number | null
  coverageValue: number | null
  groupId?: number | null
  groupName?: string
  viewStatus?: string | null
  lastCheckedAt?: string | number | null
  avgPing?: number | null
  compareAvgPing?: number | null
  pingDelta?: number | null
  errorBudgetMinutes?: number | null
  lastCheckCode?: string | null
  compareUptimeValue?: number | null
  uptimeDelta?: number | null
  [key: string]: unknown
}

/** Nulls are treated as worst so missing data never hides at the top. */
export function sortReportRows(rows: ReportRow[], key: ReportSortKey, direction: ReportSortDirection): ReportRow[] {
  const factor = direction === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const av = a[key], bv = b[key]
    if (av == null && bv == null) return String(a.name).localeCompare(String(b.name))
    if (av == null) return 1 // unknown values always sit at the bottom, in both directions
    if (bv == null) return -1
    if (key === 'lastCheckedAt') {
      const at = (value: unknown) => { const time = new Date(String(value)).getTime(); return Number.isFinite(time) ? time : 0 }
      return (at(av) - at(bv)) * factor
    }
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * factor
    return String(av).localeCompare(String(bv)) * factor
  })
}

export function reportSummary(rows: ReportRow[], target = 99) {
  const numeric = rows.filter(row => Number.isFinite(row.uptimeValue)) as Array<ReportRow & {uptimeValue: number}>
  const average = numeric.length ? numeric.reduce((sum, row) => sum + row.uptimeValue, 0) / numeric.length : null
  return {
    monitors: rows.length,
    averageUptime: average === null ? null : `${average.toFixed(2)}%`,
    belowTarget: numeric.filter(row => row.uptimeValue < target).length,
    unknownUptime: rows.length - numeric.length,
    totalDowntimeMinutes: rows.reduce((sum, row) => sum + (row.downtimeMinutes || 0), 0),
  }
}

export type ReportStatus = 'all' | 'up' | 'down' | 'maintenance' | 'stale' | 'paused' | 'pending'

export function filterReportStatus(rows: ReportRow[], status: ReportStatus) {
  if (status === 'all') return rows
  return rows.filter(row => (row.viewStatus || 'pending') === status)
}

export function reportStatusCounts(rows: ReportRow[]) {
  const counts: Record<ReportStatus, number> = {all:rows.length, up:0, down:0, maintenance:0, stale:0, paused:0, pending:0}
  for (const row of rows) {
    const status = (row.viewStatus || 'pending') as ReportStatus
    if (status in counts) counts[status]++
  }
  return counts
}

export function statusBadgeTone(status: string | null | undefined) {
  if (status === 'up') return 'badge-success'
  if (status === 'down') return 'badge-danger'
  if (status === 'maintenance') return 'badge-info'
  if (status === 'stale' || status === 'pending') return 'badge-warning'
  return 'badge-secondary'
}

export const LOW_COVERAGE = 95
export const PERIOD_MINUTES: Record<string, number> = { '24h':1440, '7d':10080, '30d':43200, '1y':525600 }

export function errorBudgetMinutes(uptime: number | null, downtime: number, period: string, target: number) {
  if (typeof uptime !== 'number' || !Number.isFinite(uptime)) return null
  const minutes = PERIOD_MINUTES[period] || PERIOD_MINUTES['30d']!
  const allowed = (100 - target) / 100 * minutes
  return Math.round(allowed - (downtime || 0))
}

export function pingDeltaClass(delta: number | null) {
  if (delta === null || delta === undefined) return 'text-secondary'
  if (delta > 0) return 'text-red-600 dark:text-red-400'
  if (delta < 0) return 'text-green-600 dark:text-green-400'
  return 'text-secondary'
}

export function errorBudgetTone(remaining: number | null, period = '30d', target = 99) {
  if (remaining === null || remaining === undefined) return 'text-secondary'
  if (remaining < 0) return 'text-red-600 dark:text-red-400'
  const minutes = PERIOD_MINUTES[period] || PERIOD_MINUTES['30d']!
  const allowed = (100 - target) / 100 * minutes
  if (remaining < 0.2 * allowed) return 'text-yellow-600 dark:text-yellow-400'
  return 'text-green-600 dark:text-green-400'
}

export type ReportFocus = 'all' | 'below99' | 'downtime' | 'paused' | 'lowCoverage' | 'overBudget' | 'declining' | 'improving'

export function filterReportRows(rows: ReportRow[], focus: ReportFocus, target = 99) {
  if (focus === 'below99') return rows.filter(row => Number.isFinite(row.uptimeValue) && (row.uptimeValue as number) < target)
  if (focus === 'downtime') return rows.filter(row => (row.downtimeMinutes || 0) > 0)
  if (focus === 'paused') return rows.filter(row => row.active === false)
  if (focus === 'lowCoverage') return rows.filter(row => row.coverageValue === null || row.coverageValue < LOW_COVERAGE)
  if (focus === 'overBudget') return rows.filter(row => Number.isFinite(row.errorBudgetMinutes) && (row.errorBudgetMinutes as number) < 0)
  if (focus === 'declining') return rows.filter(row => typeof row.uptimeDelta === 'number' && row.uptimeDelta < 0)
  if (focus === 'improving') return rows.filter(row => typeof row.uptimeDelta === 'number' && row.uptimeDelta > 0)
  return rows
}

export function reportFocusCounts(rows: ReportRow[], target = 99) {
  return {
    all: rows.length,
    below99: filterReportRows(rows, 'below99', target).length,
    downtime: filterReportRows(rows, 'downtime').length,
    paused: filterReportRows(rows, 'paused').length,
    lowCoverage: filterReportRows(rows, 'lowCoverage').length,
    overBudget: filterReportRows(rows, 'overBudget').length,
    declining: filterReportRows(rows, 'declining').length,
    improving: filterReportRows(rows, 'improving').length,
  }
}

export function groupReportRows(rows: ReportRow[]) {
  const groups = new Map<string, {key: string; name: string; rows: ReportRow[]}>()
  for (const row of rows) {
    const name = row.groupName || 'Ungrouped'
    const key = row.groupId ? `g-${row.groupId}` : 'ungrouped'
    if (!groups.has(key)) groups.set(key, {key, name, rows: []})
    groups.get(key)!.rows.push(row)
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name)).map(group => ({
    ...group, summary: reportSummary(group.rows),
  }))
}

export function uptimeDelta(current: number | null, compare: number | null): number | null {
  if (typeof current !== 'number' || typeof compare !== 'number') return null
  return Math.round((current - compare) * 100) / 100
}

export function uptimeDeltaClass(delta: number | null) {
  if (delta === null || delta === 0) return 'text-secondary'
  return delta > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'
}

export function reportTrendSummary(rows: ReportRow[]) {
  return {
    improving: rows.filter(row => typeof row.uptimeDelta === 'number' && row.uptimeDelta > 0).length,
    declining: rows.filter(row => typeof row.uptimeDelta === 'number' && row.uptimeDelta < 0).length,
  }
}

export function uptimeTone(value: number | null, target = 99): 'good'|'warn'|'poor'|'bad'|'unknown' {
  if (value === null || !Number.isFinite(value)) return 'unknown'
  if (value >= target) return 'good'
  if (value >= target - 4) return 'warn'
  if (value >= target - 9) return 'poor'
  return 'bad'
}

export function uptimeColorClass(value: number | null, target = 99) {
  const tone = uptimeTone(value, target)
  return ({good:'text-green-600 dark:text-green-400', warn:'text-yellow-600 dark:text-yellow-400',
    poor:'text-orange-600 dark:text-orange-400', bad:'text-red-600 dark:text-red-400', unknown:'text-secondary'})[tone]
}

export function uptimeBarClass(value: number | null, target = 99) {
  const tone = uptimeTone(value, target)
  return ({good:'bg-green-500', warn:'bg-yellow-500', poor:'bg-orange-500', bad:'bg-red-500', unknown:'bg-gray-400'})[tone]
}
