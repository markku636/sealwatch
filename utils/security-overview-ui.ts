// 安全總覽（/security、dashboard 安全卡）共用的顯示對照：等級／嚴重度徽章顏色、風險與狀態的 i18n 鍵。
import type { SecurityOverviewGrade, SecurityOverviewStatus } from '../shared/security-overview'

export function gradeBadgeClass(grade: SecurityOverviewGrade | string | null): string {
  return grade === 'A' ? 'badge-success' : grade === 'B' ? 'badge-info' : grade === 'C' ? 'badge-warning' : grade ? 'badge-danger' : 'badge-secondary'
}

export function severityBadgeClass(severity: string): string {
  return severity === 'critical' || severity === 'high' ? 'badge-danger' : severity === 'medium' ? 'badge-warning' : severity === 'low' ? 'badge-info' : 'badge-secondary'
}

/** 風險等級／嚴重度 → 既有 i18n 鍵（Critical、High…；none → None）。 */
export function riskLabelKey(level: string): string {
  const keys: Record<string, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Info', none: 'None' }
  return keys[level] || level
}

export function statusLabelKey(status: SecurityOverviewStatus | string): string {
  const keys: Record<string, string> = { up: 'Up', down: 'Down', pending: 'Pending', maintenance: 'Maintenance', paused: 'Paused', stale: 'Stale' }
  return keys[status] || status
}

/** 等級分佈條的色塊（Tailwind class，亮暗色都清楚）。 */
export const GRADE_BAR_COLORS: Record<SecurityOverviewGrade, string> = {
  A: 'bg-emerald-500', B: 'bg-sky-500', C: 'bg-amber-400', D: 'bg-orange-500', F: 'bg-red-500',
}
