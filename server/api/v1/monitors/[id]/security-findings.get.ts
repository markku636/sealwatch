import { z } from 'zod'
import { triageActive } from '../../../../services/security-scan/finding-lifecycle'

// S2：排程安全掃描的發現生命週期（未解決／已解決／已分流）。
const querySchema = z.object({ state: z.enum(['open', 'resolved', 'triaged', 'all']).default('all'), limit: z.coerce.number().int().min(1).max(500).default(200) }).strict()
const SEVERITY_ORDER: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 }

export default defineEventHandler(async event => {
  const scope = await requireRequestSession(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isSafeInteger(id) || id <= 0) throw createError({ statusCode: 400, message: 'Invalid monitor ID' })
  const query = querySchema.safeParse(getQuery(event))
  if (!query.success) throw createError({ statusCode: 400, message: 'Invalid query' })
  const monitor = await prisma.monitor.findFirst({ where: { id, workspaceId: scope.workspaceId, environmentId: scope.environmentId }, select: { id: true } })
  if (!monitor) throw createError({ statusCode: 404, message: 'Monitor not found' })
  const now = new Date()
  const rows = await prisma.securityFindingState.findMany({
    where: { monitorId: id, workspaceId: scope.workspaceId, environmentId: scope.environmentId },
    orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }],
    take: 500,
  })
  const items = rows.map(row => {
    const triaged = triageActive(row, now)
    const state = triaged ? 'triaged' : row.resolvedAt ? 'resolved' : 'open'
    return {
      id: row.id, key: row.key, rule: row.rule, category: row.category, severity: row.severity, title: row.title,
      firstSeenAt: row.firstSeenAt, lastSeenAt: row.lastSeenAt, resolvedAt: row.resolvedAt,
      occurrences: row.occurrences, reopenedCount: row.reopenedCount, state,
      triage: row.triage, triageNote: row.triageNote, triagedAt: row.triagedAt, triageExpiresAt: row.triageExpiresAt,
      triageExpired: row.triage !== 'open' && !triaged,
    }
  })
  const counts = { open: 0, resolved: 0, triaged: 0 }
  for (const item of items) counts[item.state as keyof typeof counts]++
  // DefectDojo 式指標：未處理依嚴重度、已解決的平均修復時間（首次出現 → 解決）
  const openBySeverity: Record<string, number> = {}
  for (const item of items) if (item.state === 'open') openBySeverity[item.severity] = (openBySeverity[item.severity] ?? 0) + 1
  const fixed = items.filter(item => item.state === 'resolved' && item.resolvedAt)
  const mttrHours = fixed.length ? Math.round(fixed.reduce((sum, item) => sum + (item.resolvedAt!.getTime() - item.firstSeenAt.getTime()), 0) / fixed.length / 360_000) / 10 : null
  const filtered = items
    .filter(item => query.data.state === 'all' || item.state === query.data.state)
    .sort((a, b) => (a.state === 'open' ? 0 : 1) - (b.state === 'open' ? 0 : 1) || (SEVERITY_ORDER[b.severity] ?? 0) - (SEVERITY_ORDER[a.severity] ?? 0))
    .slice(0, query.data.limit)
  return { ok: true, data: filtered, counts, stats: { openBySeverity, mttrHours, resolvedCount: fixed.length } }
})
