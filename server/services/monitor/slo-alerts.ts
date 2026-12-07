// D6：SLO 燒速／預算用完告警（參考 Datadog SLO alerts、Google SRE Workbook 多視窗燒速）。
// worker 每 5 分鐘掃一次有設 SLO 的啟用中監控：
//   - fast-burn：1 小時燒速 ≥ 14.4 倍且 6 小時 ≥ 6 倍 → 每個監控／通道每 6 小時最多一次
//   - exhausted：視窗內停機已超過預算 → 每個監控／通道每個視窗最多一次
// 走既有通知佇列（notification_outbox＋notification_dedupe），多個 worker 同時掃也只會發一次。
import { createHash, randomUUID } from 'node:crypto'
import { workerPrisma } from '../../utils/worker-prisma'
import { monitorSlos } from '../uptime/slo'
import { formatBudget, type SloSummary } from '../../../shared/slo'

const SCAN_LIMIT = 2000

export function sloAlertMessage(name: string, slo: SloSummary): string {
  const used = `${formatBudget(slo.usedMs)} of ${formatBudget(slo.budgetMs)} error budget used (SLO ${slo.target}% over ${slo.windowDays} days)`
  return slo.state === 'exhausted'
    ? `${name} has used its whole error budget: ${used}.`
    : `${name} is burning its error budget ${slo.burnRate1h}× faster than allowed over the last hour (${slo.burnRate6h}× over 6 hours); ${used}.`
}

export async function evaluateSloAlerts(db: any = workerPrisma, now = new Date()): Promise<number> {
  const monitors = await db.monitor.findMany({
    where: { active: true, sloTarget: { not: null } },
    select: { id: true, name: true, workspaceId: true, environmentId: true, sloTarget: true, sloWindowDays: true },
    orderBy: { id: 'asc' }, take: SCAN_LIMIT,
  })
  if (!monitors.length) return 0
  const slos = await monitorSlos(monitors, db, now)
  let queued = 0
  for (const monitor of monitors) {
    const slo = slos.get(monitor.id)
    if (!slo || (slo.state !== 'fast-burn' && slo.state !== 'exhausted')) continue
    const windowMs = slo.windowDays * 86_400_000
    const bucket = slo.state === 'exhausted' ? `exhausted:${slo.windowDays}:${Math.floor(now.getTime() / windowMs)}` : `burn:${Math.floor(now.getTime() / (6 * 3_600_000))}`
    queued += await db.$transaction(async (tx: any) => {
      const channels = await tx.notification.findMany({
        where: { workspaceId: monitor.workspaceId, active: true, OR: [{ isDefault: true }, { monitorNotifications: { some: { monitorId: monitor.id } } }] },
        select: { id: true }, take: 1000,
      })
      if (!channels.length) return 0
      const runId = randomUUID()
      const code = slo.state === 'exhausted' ? 'SLO_BUDGET_EXHAUSTED' : 'SLO_FAST_BURN'
      const rows = channels.map((channel: any) => ({
        runId, eventType: 'slo', notificationId: channel.id, workspaceId: monitor.workspaceId, environmentId: monitor.environmentId, monitorId: monitor.id,
        dedupeKey: createHash('sha256').update(`slo:${monitor.id}:${channel.id}:${bucket}`).digest('hex'),
        payload: { monitorId: monitor.id, name: monitor.name, status: 1, ping: null, code, time: now.toISOString(), detail: sloAlertMessage(monitor.name, slo), slo },
      }))
      const fresh = await tx.notificationDedupe.createManyAndReturn({
        data: rows.map((row: any) => ({ key: row.dedupeKey, monitorId: monitor.id, workspaceId: monitor.workspaceId, environmentId: monitor.environmentId, notificationId: row.notificationId })),
        skipDuplicates: true, select: { key: true },
      })
      const keys = new Set(fresh.map((row: any) => row.key))
      if (keys.size) await tx.notificationOutbox.createMany({ data: rows.filter((row: any) => keys.has(row.dedupeKey)), skipDuplicates: true })
      return keys.size
    })
  }
  return queued
}
