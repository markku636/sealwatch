// D9：延遲異常告警（參考 Datadog anomaly monitor）。沿用「延遲對比平常」的同時段基準：
// 最近 1 小時 UP 延遲中位數 vs 過去 7 天同一小時的中位數與 MAD，robust z ≥ 3 且至少慢 1.5 倍才算異常。
// worker 每 5 分鐘（與 SLO 同一輪）掃有開啟的啟用中監控；每個監控／通道每 3 小時最多一次，走 outbox＋dedupe。
import { createHash, randomUUID } from 'node:crypto'
import { workerPrisma } from '../../utils/worker-prisma'
import { computeLatencyBaseline, computeRequestPhases } from '../../utils/latency-baseline'
import type { PhaseChange } from '../../../shared/request-phases'
import { isScoreMonitorType } from '../../../shared/monitor-types'

const SCAN_LIMIT = 500
const BUCKET_MS = 3 * 3_600_000

const PHASE_NAMES: Record<string, string> = { dns: 'DNS lookup', connect: 'TCP connect', tls: 'TLS handshake', ttfb: 'Time to first byte (server)', download: 'Download' }

export function anomalyMessage(name: string, result: { recent: { median: number | null }; baseline: { median: number | null }; ratio: number | null }, phase?: PhaseChange | null): string {
  const now = Math.round(result.recent.median ?? 0), usual = Math.round(result.baseline.median ?? 0)
  const base = `${name} is slower than usual for this time of day: median ${now} ms over the last hour vs ${usual} ms normally (${result.ratio ?? '?'}×).`
  // 有請求分段時指出變慢的那一段，值班的人一眼知道先看 DNS、網路、TLS 還是伺服器
  return phase ? `${base} Slowest change: ${PHASE_NAMES[phase.phase] ?? phase.phase} is ${phase.ratio}× slower (+${phase.deltaMs} ms).` : base
}

export async function evaluateLatencyAnomalies(db: any = workerPrisma, now = new Date()): Promise<number> {
  const monitors = await db.monitor.findMany({
    where: { active: true, latencyAnomalyAlert: true },
    select: { id: true, name: true, type: true, workspaceId: true, environmentId: true },
    orderBy: { id: 'asc' }, take: SCAN_LIMIT,
  })
  let queued = 0
  for (const monitor of monitors) {
    // 分數型（健檢、安全掃描、比較）的 ping 是 0–100 分，不是延遲
    if (isScoreMonitorType(monitor.type) || monitor.type === 'push') continue
    const result = await computeLatencyBaseline(monitor.id, db, now)
    if (result.status !== 'elevated') continue
    const phase = (await computeRequestPhases(monitor.id, db, now, 3_600_000).catch(() => null))?.changed ?? null
    const bucket = Math.floor(now.getTime() / BUCKET_MS)
    queued += await db.$transaction(async (tx: any) => {
      const channels = await tx.notification.findMany({
        where: { workspaceId: monitor.workspaceId, active: true, OR: [{ isDefault: true }, { monitorNotifications: { some: { monitorId: monitor.id } } }] },
        select: { id: true }, take: 1000,
      })
      if (!channels.length) return 0
      const runId = randomUUID()
      const rows = channels.map((channel: any) => ({
        runId, eventType: 'latency-anomaly', notificationId: channel.id, workspaceId: monitor.workspaceId, environmentId: monitor.environmentId, monitorId: monitor.id,
        dedupeKey: createHash('sha256').update(`anomaly:${monitor.id}:${channel.id}:${bucket}`).digest('hex'),
        payload: { monitorId: monitor.id, name: monitor.name, status: 1, ping: Math.round(result.recent.median ?? 0), code: 'LATENCY_ANOMALY', time: now.toISOString(), detail: anomalyMessage(monitor.name, result, phase), ratio: result.ratio, zScore: result.zScore, ...(phase ? { phase: phase.phase } : {}) },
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
