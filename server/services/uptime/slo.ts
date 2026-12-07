// D6：從心跳／每小時 rollup 算 SLO 摘要（視窗、最近 1 小時、最近 6 小時）。API 與告警共用。
import { uptimeWindows } from './rollup-reader'
import { isValidSloTarget, sloSummary, type SloSummary } from '../../../shared/slo'

interface SloMonitor { id: number; sloTarget: number | null; sloWindowDays: number | null }

/** 一次查多個監控（告警掃描用）；沒設 SLO 的監控不在回傳的 Map 裡 */
export async function monitorSlos(monitors: SloMonitor[], db?: any, now = new Date()): Promise<Map<number, SloSummary>> {
  const tracked = monitors.filter(monitor => isValidSloTarget(monitor.sloTarget))
  const result = new Map<number, SloSummary>()
  if (!tracked.length) return result
  // 視窗天數可能不同：依天數分批，同一批共用一組時間窗
  const byWindow = new Map<number, SloMonitor[]>()
  for (const monitor of tracked) {
    const days = monitor.sloWindowDays || 30
    byWindow.set(days, [...(byWindow.get(days) || []), monitor])
  }
  for (const [days, group] of byWindow) {
    const windows = [
      { key: 'window', start: new Date(now.getTime() - days * 86_400_000), end: now },
      { key: 'hour', start: new Date(now.getTime() - 3_600_000), end: now },
      { key: 'six', start: new Date(now.getTime() - 6 * 3_600_000), end: now },
    ]
    const values = await uptimeWindows(group.map(monitor => monitor.id), windows, ...(db ? [db] : []))
    for (const monitor of group) {
      const span = (key: string) => { const value = values.get(`${monitor.id}:${key}`); return value ? { uptimeMs: value.uptimeMs, downtimeMs: value.downtimeMs } : null }
      result.set(monitor.id, sloSummary({ target: monitor.sloTarget!, windowDays: days, window: span('window') || { uptimeMs: 0, downtimeMs: 0 }, hour: span('hour'), sixHours: span('six') }))
    }
  }
  return result
}

export async function monitorSlo(monitor: SloMonitor, db?: any): Promise<SloSummary | null> {
  return (await monitorSlos([monitor], db)).get(monitor.id) ?? null
}
