/**
 * 安全總覽（/security、dashboard 安全卡、REST）：每個開了安全掃描的監控一列——最新報告的等級／分數／風險、
 * 未處理發現（依嚴重度）、最近 7 天新出現的發現、上次掃描時間。純函式，DB 讀取在 server/utils/security-overview.ts。
 * 「未處理」＝尚未解決（resolved_at 為空），且沒有仍有效的分流（accepted／false_positive 未到期）。
 */
export const SECURITY_OVERVIEW_GRADES = ['A', 'B', 'C', 'D', 'F'] as const
export type SecurityOverviewGrade = (typeof SECURITY_OVERVIEW_GRADES)[number]
export const SECURITY_OVERVIEW_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const
export type SecurityOverviewSeverity = (typeof SECURITY_OVERVIEW_SEVERITIES)[number]
export const SECURITY_OVERVIEW_LIMIT = 500
export type SecurityOverviewStatus = 'up' | 'down' | 'pending' | 'maintenance' | 'paused' | 'stale'

export interface SecurityOverviewRow {
  id: number
  name: string
  /** 只留 host，不回完整 URL（query 可能帶 token）。 */
  host: string | null
  grade: SecurityOverviewGrade | null
  score: number | null
  riskLevel: string | null
  findingCount: number | null
  openBySeverity: Record<SecurityOverviewSeverity, number>
  /** 未處理的 high＋critical。 */
  openHigh: number
  newLast7d: number
  lastScanAt: string | null
  minScore: number
  status: SecurityOverviewStatus
}

export interface SecurityOverviewTotals {
  monitors: number
  scanned: number
  byGrade: Record<SecurityOverviewGrade, number>
  openHigh: number
  /** 至少有一個未處理 high 以上發現的監控數。 */
  monitorsWithOpenHigh: number
  newLast7d: number
}

export interface SecurityOverview { monitors: SecurityOverviewRow[]; totals: SecurityOverviewTotals; truncated: boolean }

export interface OverviewMonitorInput {
  id: number; name: string; minScore: number; status: SecurityOverviewStatus
}
export interface OverviewReportInput {
  monitorId: number; checkedAt: Date | string; score: unknown; grade: unknown; riskLevel: unknown
  findingCount: unknown; host: unknown; url: unknown
}
export interface OverviewFindingInput { monitorId: number; severity: string; open: number; newLast7d: number }

const emptySeverities = (): Record<SecurityOverviewSeverity, number> => ({ critical: 0, high: 0, medium: 0, low: 0, info: 0 })
const emptyGrades = (): Record<SecurityOverviewGrade, number> => ({ A: 0, B: 0, C: 0, D: 0, F: 0 })

export function normalizeGrade(value: unknown): SecurityOverviewGrade | null {
  if (typeof value !== 'string') return null
  const letter = value.trim().toUpperCase().charAt(0)
  return (SECURITY_OVERVIEW_GRADES as readonly string[]).includes(letter) ? letter as SecurityOverviewGrade : null
}

function finiteNumber(value: unknown): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
  return Number.isFinite(number) ? number : null
}

/** 報告裡的 host 優先；沒有就從（已去敏感的）url 取 host；都不行回 null。 */
export function reportHost(host: unknown, url: unknown): string | null {
  if (typeof host === 'string' && host.trim()) return host.trim().slice(0, 253)
  if (typeof url === 'string') { try { return new URL(url).hostname || null } catch { return null } }
  return null
}

export function buildSecurityOverview(input: {
  monitors: OverviewMonitorInput[]; reports: OverviewReportInput[]; findings: OverviewFindingInput[]; truncated?: boolean
}): SecurityOverview {
  const reports = new Map(input.reports.map(report => [report.monitorId, report]))
  const findings = new Map<number, { open: Record<SecurityOverviewSeverity, number>; newLast7d: number }>()
  for (const row of input.findings) {
    const entry = findings.get(row.monitorId) || { open: emptySeverities(), newLast7d: 0 }
    const severity = (SECURITY_OVERVIEW_SEVERITIES as readonly string[]).includes(row.severity) ? row.severity as SecurityOverviewSeverity : null
    if (severity) entry.open[severity] += Number(row.open) || 0
    entry.newLast7d += Number(row.newLast7d) || 0
    findings.set(row.monitorId, entry)
  }
  const totals: SecurityOverviewTotals = { monitors: 0, scanned: 0, byGrade: emptyGrades(), openHigh: 0, monitorsWithOpenHigh: 0, newLast7d: 0 }
  const monitors = input.monitors.map(monitor => {
    const report = reports.get(monitor.id)
    const state = findings.get(monitor.id)
    const openBySeverity = state ? { ...state.open } : emptySeverities()
    const openHigh = openBySeverity.critical + openBySeverity.high
    const checkedAt = report ? new Date(report.checkedAt) : null
    const row: SecurityOverviewRow = {
      id: monitor.id, name: monitor.name,
      host: report ? reportHost(report.host, report.url) : null,
      grade: report ? normalizeGrade(report.grade) : null,
      score: report ? finiteNumber(report.score) : null,
      riskLevel: report && typeof report.riskLevel === 'string' ? report.riskLevel : null,
      findingCount: report ? finiteNumber(report.findingCount) : null,
      openBySeverity, openHigh,
      newLast7d: state?.newLast7d ?? 0,
      lastScanAt: checkedAt && Number.isFinite(checkedAt.getTime()) ? checkedAt.toISOString() : null,
      minScore: monitor.minScore, status: monitor.status,
    }
    totals.monitors++
    if (row.lastScanAt) totals.scanned++
    if (row.grade) totals.byGrade[row.grade]++
    totals.openHigh += openHigh
    if (openHigh > 0) totals.monitorsWithOpenHigh++
    totals.newLast7d += row.newLast7d
    return row
  })
  return { monitors, totals, truncated: !!input.truncated }
}

export type SecurityOverviewSort = 'grade' | 'risk' | 'name'
const GRADE_RANK: Record<string, number> = { F: 0, D: 1, C: 2, B: 3, A: 4 }
const RISK_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4, none: 5 }

/** 預設把最需要處理的放前面：等級差的、風險高的在前；沒有報告的排最後。 */
export function sortSecurityOverview(rows: SecurityOverviewRow[], sort: SecurityOverviewSort, descending = false): SecurityOverviewRow[] {
  const key = (row: SecurityOverviewRow): number | string => sort === 'name' ? row.name.toLocaleLowerCase()
    : sort === 'grade' ? (row.grade ? GRADE_RANK[row.grade]! : 99)
      : (row.riskLevel && row.riskLevel in RISK_RANK ? RISK_RANK[row.riskLevel]! : 99)
  const sorted = [...rows].sort((a, b) => {
    const ka = key(a), kb = key(b)
    const order = typeof ka === 'string' ? ka.localeCompare(kb as string) : (ka as number) - (kb as number)
    return order || b.openHigh - a.openHigh || a.id - b.id
  })
  return descending ? sorted.reverse() : sorted
}

export function filterSecurityOverview(rows: SecurityOverviewRow[], options: { openHighOnly?: boolean }): SecurityOverviewRow[] {
  return options.openHighOnly ? rows.filter(row => row.openHigh > 0) : rows
}
