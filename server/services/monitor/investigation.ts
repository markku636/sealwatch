// 失敗调查證據包：把分散的 heartbeat／TLS／健檢報告／失敗截圖／通知紀錄
// 彙整成一份可下載、不含 secret 的 JSON，供值班或 agent 判斷。
import { Prisma } from '@prisma/client'
import { prisma } from '../../utils/prisma'
import { hydrateMonitor } from '../../utils/monitor-secrets'
import { computeLatencyBaseline, computeRequestPhases } from '../../utils/latency-baseline'
import { hintText, investigationHints, type InvestigationHint } from '../../../shared/investigation-hints'

export interface InvestigationBundle {
  generatedAt: string
  monitor: { id: number; name: string; type: string; active: boolean; interval: number; urlHost: string | null }
  latest: { status: number; checkCode: string | null; time: string | null; ping: number } | null
  heartbeats: Array<{ time: string; status: number; checkCode: string | null; ping: number; important: boolean }>
  tls: { daysRemaining: number; issuer: string; validTo: string; valid: boolean } | null
  auditReports: Array<{ checkedAt: string; score: number | null; grade: string | null; failedChecks: string[] }>
  browserEvidence: { available: boolean; checkedAt: string | null; metrics: unknown; endpoint: string }
  notifications: Array<{ eventType: string; status: string; attempts: number; errorCode: string | null; createdAt: string }>
  /** D12：依規則推測的可能原因（不依賴 LLM，標信心程度） */
  hints: InvestigationHint[]
  agentHint: string
}

const LIMITS = { heartbeats: 50, auditReports: 5, notifications: 20 }

export async function buildInvestigationBundle(
  monitorId: number,
  workspaceId: number,
  environmentId: number,
  db: any = prisma,
): Promise<InvestigationBundle | null> {
  const monitor = await db.monitor.findFirst({
    where: { id: monitorId, workspaceId, environmentId },
    select: { id: true, name: true, type: true, active: true, interval: true, url: true, tlsInfo: true, workspaceId: true, environmentId: true, requestSecrets: true },
  })
  if (!monitor) return null

  const [beats, audits, evidence, notifications] = await Promise.all([
    db.heartbeat.findMany({
      where: { monitorId }, orderBy: [{ time: 'desc' }, { id: 'desc' }], take: LIMITS.heartbeats,
      select: { time: true, status: true, checkCode: true, ping: true, important: true, configVersion: true },
    }),
    db.visualCheckArtifact.findMany({
      where: { monitorId, viewportLabel: 'audit-report' }, orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }],
      take: LIMITS.auditReports, select: { checkedAt: true, metrics: true },
    }),
    db.visualCheckArtifact.findFirst({
      where: { monitorId, viewportLabel: 'flow-fail' }, orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }],
      select: { checkedAt: true, metrics: true },
    }),
    db.notificationOutbox.findMany({
      where: { monitorId }, orderBy: { id: 'desc' }, take: LIMITS.notifications,
      select: { eventType: true, status: true, attempts: true, errorCode: true, createdAt: true },
    }),
  ])

  let host: string | null = null
  // url 是加密欄位（存在 requestSecrets）：解開後只取主機名，證據包不帶完整網址
  try { const url = hydrateMonitor(monitor).url; host = url ? new URL(url).hostname : null } catch { host = null }
  const tls: any = monitor.tlsInfo
  const tlsInfo = tls && typeof tls === 'object' && Number.isFinite(Number(tls.daysRemaining)) ? {
    daysRemaining: Number(tls.daysRemaining), issuer: String(tls.issuer || '').slice(0, 200),
    validTo: tls.validTo instanceof Date ? tls.validTo.toISOString() : String(tls.validTo || ''),
    valid: tls.valid === true,
  } : null
  const latest = beats[0] ? {
    status: beats[0].status, checkCode: beats[0].checkCode, time: beats[0].time.toISOString(), ping: beats[0].ping || 0,
  } : null
  // D12：可能原因。相關訊號各自失敗不影響證據包本身
  let firstFailure: Date | null = null
  for (const beat of beats) { if (beat.status !== 0) break; firstFailure = beat.time }
  const [latency, phases, related] = await Promise.all([
    computeLatencyBaseline(monitor.id, db).catch(() => null),
    computeRequestPhases(monitor.id, db).catch(() => null),
    firstFailure ? relatedFailures(db, monitor, firstFailure).catch(() => null) : Promise.resolve(null),
  ])
  const failedStep = Array.isArray((evidence?.metrics as any)?.flowSteps) ? (evidence!.metrics as any).flowSteps.find((step: any) => step?.status === 'fail') : null
  const latestAudit: any = audits[0]?.metrics
  const hints = investigationHints({
    type: monitor.type,
    heartbeats: beats.map((row: any) => ({ time: row.time.toISOString(), status: row.status, checkCode: row.checkCode, configVersion: row.configVersion ?? null })),
    tls: tlsInfo ? { daysRemaining: tlsInfo.daysRemaining, valid: tlsInfo.valid } : null,
    latency: latency ? { status: latency.status, ratio: latency.ratio } : null,
    phases,
    related,
    flowStep: failedStep ? { index: Number(failedStep.index) || 0, action: String(failedStep.action || ''), detail: failedStep.detail ? String(failedStep.detail) : null } : null,
    failedChecks: Array.isArray(latestAudit?.checks) ? latestAudit.checks.filter((check: any) => check?.status === 'fail').map((check: any) => String(check.id)) : [],
  })
  const agentHint = [
    `Monitor #${monitor.id} (${monitor.name}, ${monitor.type})`,
    latest ? `Latest: ${latest.checkCode || 'UNKNOWN'} at ${latest.time} (ping/score ${latest.ping})` : 'No heartbeat yet',
    `Recent DOWN count: ${beats.filter((row: any) => row.status === 0).length}/${beats.length}`,
    tlsInfo ? `TLS: ${tlsInfo.daysRemaining} days left, valid=${tlsInfo.valid}` : 'No cached TLS info',
    `Alert delivery: ${notifications.filter((row: any) => row.status !== 'delivered').length} undelivered`,
    ...(hints.length ? ['Likely causes (rule-based, not certain):', ...hints.map(hint => `- ${hintText(hint)}`)] : []),
  ].join('\n')

  return {
    generatedAt: new Date().toISOString(),
    monitor: { id: monitor.id, name: monitor.name, type: monitor.type, active: monitor.active, interval: monitor.interval, urlHost: host },
    latest,
    heartbeats: beats.map((row: any) => ({ time: row.time.toISOString(), status: row.status, checkCode: row.checkCode, ping: row.ping || 0, important: row.important })),
    tls: tlsInfo,
    auditReports: audits.map((row: any) => {
      const metrics: any = row.metrics
      return {
        checkedAt: row.checkedAt.toISOString(), score: Number.isFinite(metrics?.score) ? Number(metrics.score) : null,
        grade: typeof metrics?.grade === 'string' ? metrics.grade : null,
        failedChecks: Array.isArray(metrics?.checks) ? metrics.checks.filter((check: any) => check?.status === 'fail').map((check: any) => String(check.id)) : [],
      }
    }),
    browserEvidence: {
      available: !!evidence, checkedAt: evidence ? evidence.checkedAt.toISOString() : null,
      metrics: evidence?.metrics ?? null, endpoint: `/api/v1/monitors/${monitor.id}/visual-artifacts`,
    },
    notifications: notifications.map((row: any) => ({
      eventType: row.eventType, status: row.status, attempts: row.attempts,
      errorCode: row.errorCode, createdAt: row.createdAt.toISOString(),
    })),
    hints,
    agentHint,
  }
}

/** 本監控開始失敗前後 15 分鐘內也轉為 DOWN、目前仍 DOWN 的其他啟用中監控（同工作區、同環境） */
async function relatedFailures(db: any, monitor: { id: number; workspaceId: number; environmentId: number }, since: Date): Promise<{ down: number; total: number }> {
  const from = new Date(since.getTime() - 15 * 60_000), to = new Date(since.getTime() + 15 * 60_000)
  const [row]: Array<{ down: number; total: number }> = await db.$queryRaw(Prisma.sql`
    SELECT count(*) FILTER (WHERE s.status = 0 AND s.status_changed_at BETWEEN ${from} AND ${to})::int AS down, count(*)::int AS total
    FROM monitors m LEFT JOIN monitor_states s ON s.monitor_id = m.id
    WHERE m.workspace_id = ${monitor.workspaceId} AND m.environment_id = ${monitor.environmentId} AND m.active AND m.id <> ${monitor.id}`)
  return { down: Number(row?.down ?? 0), total: Number(row?.total ?? 0) }
}
