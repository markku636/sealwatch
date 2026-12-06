// P3-D8：組合監控子監控即時狀態（REST 與 MCP 共用；用 shared/composite-monitor 即時計算，不落地）。
import { prisma } from './prisma'
import { hydrateMonitor } from './monitor-secrets'
import { evaluateComposite, parseCompositeConfig, type CompositeConfig } from '../../shared/composite-monitor'

export async function compositeChildren(scope: { workspaceId: number; environmentId: number }, id: number) {
  const monitor = await prisma.monitor.findFirst({ where: { id, workspaceId: scope.workspaceId, environmentId: scope.environmentId } })
  if (!monitor) throw createError({ statusCode: 404, message: 'Monitor not found' })
  if (monitor.type !== 'composite') throw createError({ statusCode: 400, message: 'Not a composite monitor' })
  const parsed = parseCompositeConfig(hydrateMonitor(monitor).body)
  if (!parsed.ok) return { ok: true, data: { configError: (parsed as { error: string }).error, children: [] } }
  const config = (parsed as { config: CompositeConfig }).config
  // 與 checker 相同的範圍：同 workspace＋environment、啟用中、非組合監控、不含自己
  const rows = await prisma.monitor.findMany({
    where: { id: { in: config.children.filter(child => child !== id) }, workspaceId: scope.workspaceId, environmentId: scope.environmentId, active: true, type: { not: 'composite' } },
    select: { id: true, name: true, type: true, states: { select: { status: true, checkedAt: true }, take: 1 } },
  })
  const byId = new Map(rows.map(row => [row.id, row]))
  const children = config.children.map(childId => {
    const row = byId.get(childId)
    if (!row) return { id: childId, name: null, type: null, status: null, checkedAt: null, available: false, counted: false }
    const status = row.states[0]?.status ?? null
    return { id: row.id, name: row.name, type: row.type, status, checkedAt: row.states[0]?.checkedAt?.toISOString() ?? null, available: true, counted: status === 0 || status === 1 }
  })
  const result = evaluateComposite(children.filter(child => child.available).map(child => ({ id: child.id, name: child.name!, status: child.status })), config)
  return { ok: true, data: { rule: config.rule, min: config.min, result: { status: result.status, up: result.up, down: result.down, counted: result.counted, msg: result.msg }, children } }
}
