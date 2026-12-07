import { supportedScheduledTypes } from '../services/monitor/runtime-config'
import { traceUrl } from '../../shared/trace-context'
/** Public/list DTOs must never spread credential-bearing Prisma records. */
export function monitorSummary(monitor: any) {
  return {
    id: monitor.id, workspaceId: monitor.workspaceId, environmentId: monitor.environmentId, name: monitor.name, description: monitor.description, type: monitor.type,
    active: monitor.active, scheduleSupported:supportedScheduledTypes.includes(monitor.type),runtimeStatus:monitor.type==='push'?'push':!monitor.active?'paused':supportedScheduledTypes.includes(monitor.type)?'scheduled':'unsupported', interval: monitor.interval, retryInterval: monitor.retryInterval,
    timeout: monitor.timeout, maxretries: monitor.maxretries, weight: monitor.weight,
    createdAt: monitor.createdAt, parent: monitor.parent, groupId: monitor.groupId ?? null, tags: monitor.tags || [],
    // D6：SLO 目標不是敏感設定，列表與報表要用（報表依監控自己的目標算預算）
    ...(monitor.sloTarget != null ? { sloTarget: monitor.sloTarget, sloWindowDays: monitor.sloWindowDays ?? 30 } : {}),
    heartbeats: (monitor.heartbeats || []).map(heartbeatSummary),
  }
}

export function heartbeatSummary(heartbeat: any) {
  return { id: String(heartbeat.id), monitorId: heartbeat.monitorId, status: heartbeat.status,
    time: heartbeat.time, ping: heartbeat.ping, important: heartbeat.important,
    duration: heartbeat.duration, checkCode: heartbeat.checkCode, assertionResults: heartbeat.assertionResults,
    ...(heartbeat.traceId ? { traceId: heartbeat.traceId } : {}), ...(heartbeat.timing ? { timing: heartbeat.timing } : {}), msg: heartbeat.status === 1 ? 'Up' : heartbeat.status === 3 ? 'Under maintenance' : heartbeat.status === 2 ? 'Pending' : 'Check failed' }
}

/** 有 trace 網址範本時，替心跳補上可點的 traceUrl（範本由呼叫端從 traceSettings() 取）。 */
export function withTraceUrl<T extends { traceId?: string }>(summary: T, template: string): T & { traceUrl?: string } {
  const url = summary.traceId ? traceUrl(template, summary.traceId) : null
  return url ? { ...summary, traceUrl: url } : summary
}
