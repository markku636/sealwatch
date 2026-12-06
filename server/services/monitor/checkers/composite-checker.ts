// server/services/monitor/checkers/composite-checker.ts
// 組合監控（P3-D8）：讀同一 workspace／environment 子監控的目前狀態（monitor_states），不對外送請求。
// 規則與判斷在 shared/composite-monitor.ts（純函式、有單元測試）。
import type { CheckResult } from '../checker'
import { workerPrisma } from '../../../utils/worker-prisma'
import { evaluateComposite, parseCompositeConfig, type CompositeChild } from '../../../../shared/composite-monitor'

export interface CompositeDeps { loadChildren?: (monitor: any, ids: number[]) => Promise<CompositeChild[]> }

async function defaultLoadChildren(monitor: any, ids: number[]): Promise<CompositeChild[]> {
  // 範圍限定同一 workspace＋environment、排除自己與其他組合監控（避免互相參照形成迴圈）、只看啟用中的
  const rows = await workerPrisma.monitor.findMany({
    where: { id: { in: ids.filter(id => id !== monitor.id) }, workspaceId: monitor.workspaceId, environmentId: monitor.environmentId, active: true, type: { not: 'composite' } },
    select: { id: true, name: true, states: { select: { status: true }, take: 1 } },
  })
  return rows.map(row => ({ id: row.id, name: row.name, status: row.states[0]?.status ?? null }))
}

export async function checkComposite(monitor: any, startTime = Date.now(), deps: CompositeDeps = {}): Promise<CheckResult> {
  const parsed = parseCompositeConfig(monitor.body)
  if (!parsed.ok) return { status: 0, ping: 0, msg: (parsed as { error: string }).error, code: 'CONFIG_ERROR' }
  const config = (parsed as { config: import('../../../../shared/composite-monitor').CompositeConfig }).config
  const children = await (deps.loadChildren || defaultLoadChildren)(monitor, config.children)
  const result = evaluateComposite(children, config)
  return { status: result.status, ping: Date.now() - startTime, msg: result.msg, ...(result.status === 0 ? { code: 'COMPOSITE_RULE_FAILED' } : {}) }
}
