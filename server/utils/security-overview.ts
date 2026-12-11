// 安全總覽（REST 與 dashboard 共用）：純讀，限 workspace／environment，最多 500 個監控。
// 每個監控的最新 security-report 用 LATERAL 取一筆（走既有索引 (monitor_id, checked_at desc)），
// 只挑摘要欄位出來，不把整份報告搬出資料庫；未處理發現依嚴重度彙總。
import { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import { hydrateMonitor } from './monitor-secrets'
import {
  buildSecurityOverview, SECURITY_OVERVIEW_LIMIT,
  type OverviewFindingInput, type OverviewMonitorInput, type OverviewReportInput, type SecurityOverview, type SecurityOverviewStatus,
} from '../../shared/security-overview'

const SECURITY_TYPES = ['website-security-audit', 'security-scan']
const NEW_WINDOW_DAYS = 7

/** 讀設定 body：合併類型看 security 半邊，舊型別看整份；解不開當成預設（啟用、門檻 60）。 */
export function securityOverviewConfig(monitor: { type: string; body?: unknown }): { enabled: boolean; minScore: number } {
  let config: any = {}
  try { config = typeof monitor.body === 'string' ? JSON.parse(monitor.body) : monitor.body || {} } catch { config = {} }
  const part = monitor.type === 'website-security-audit' ? config?.security || {} : config || {}
  const minScore = Number(part?.minScore)
  return { enabled: part?.enabled !== false, minScore: Number.isFinite(minScore) ? minScore : 60 }
}

function viewStatus(monitor: { active: boolean; interval: number; timeout: number; states?: Array<{ status: number; checkedAt: Date }> }, now: number): SecurityOverviewStatus {
  const state = monitor.states?.[0]
  if (!monitor.active) return 'paused'
  if (!state) return 'pending'
  if (state.checkedAt.getTime() + Math.max(monitor.interval * 2, monitor.interval + monitor.timeout) * 1000 < now) return 'stale'
  return ({ 0: 'down', 1: 'up', 3: 'maintenance' } as Record<number, SecurityOverviewStatus>)[state.status] || 'pending'
}

export async function securityOverview(scope: { workspaceId: number; environmentId: number }, db: typeof prisma = prisma, now = new Date()): Promise<SecurityOverview> {
  const rows = await db.monitor.findMany({
    where: { workspaceId: scope.workspaceId, environmentId: scope.environmentId, type: { in: SECURITY_TYPES } },
    select: { id: true, name: true, type: true, active: true, interval: true, timeout: true, workspaceId: true, environmentId: true,
      body: true, requestSecrets: true, states: { take: 1, select: { status: true, checkedAt: true } } },
    orderBy: { id: 'asc' },
    take: SECURITY_OVERVIEW_LIMIT + 1,
  })
  const truncated = rows.length > SECURITY_OVERVIEW_LIMIT
  const monitors: OverviewMonitorInput[] = []
  for (const row of rows.slice(0, SECURITY_OVERVIEW_LIMIT)) {
    let body: unknown = row.body
    try { body = hydrateMonitor(row).body } catch { /* 解不開就用預設設定 */ }
    const config = securityOverviewConfig({ type: row.type, body })
    if (!config.enabled) continue // 只開網站健檢的合併監控不算安全監控
    monitors.push({ id: row.id, name: row.name, minScore: config.minScore, status: viewStatus(row, now.getTime()) })
  }
  const ids = monitors.map(monitor => monitor.id)
  if (!ids.length) return buildSecurityOverview({ monitors, reports: [], findings: [], truncated })

  const reports = await db.$queryRaw<OverviewReportInput[]>(Prisma.sql`
    SELECT selected.id AS "monitorId", r.checked_at AS "checkedAt",
      r.metrics->'score' AS score, r.metrics->>'grade' AS grade, r.metrics->>'riskLevel' AS "riskLevel",
      CASE WHEN jsonb_typeof(r.metrics->'findings') = 'array' THEN jsonb_array_length(r.metrics->'findings') END AS "findingCount",
      r.metrics->>'host' AS host, r.metrics->>'finalUrl' AS url
    FROM unnest(ARRAY[${Prisma.join(ids)}]::int[]) AS selected(id)
    CROSS JOIN LATERAL (
      SELECT checked_at, metrics FROM visual_check_artifacts
      WHERE monitor_id = selected.id AND viewport_label = 'security-report'
      ORDER BY checked_at DESC, id DESC LIMIT 1
    ) r`)
  const since = new Date(now.getTime() - NEW_WINDOW_DAYS * 86_400_000)
  const findings = await db.$queryRaw<OverviewFindingInput[]>(Prisma.sql`
    SELECT monitor_id AS "monitorId", severity,
      count(*) FILTER (WHERE resolved_at IS NULL AND NOT (triage IN ('accepted', 'false_positive') AND (triage_expires_at IS NULL OR triage_expires_at > ${now})))::int AS open,
      count(*) FILTER (WHERE resolved_at IS NULL AND first_seen_at >= ${since})::int AS "newLast7d"
    FROM security_finding_states
    WHERE workspace_id = ${scope.workspaceId} AND environment_id = ${scope.environmentId} AND monitor_id = ANY(ARRAY[${Prisma.join(ids)}]::int[])
    GROUP BY monitor_id, severity`)
  return buildSecurityOverview({ monitors, reports, findings, truncated })
}
