import { z } from 'zod'
import { redactAuditReport } from '../../../../services/monitor/checkers/site-audit-checker'
import { listMonitorBrunoRuns } from '../../../../services/bruno/monitor-runs'

// kind=bruno：bruno-suite 監控每次檢查的逐 collection 報告（計劃書 20261212-0010 §3.4）。
// 併在這支「報告」路由而不是另開 /bruno-runs：多一支路由會讓 Nitro typed routes 的型別推導超過 TS 深度上限（TS2589）。
const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(10),
  kind: z.enum(['audit', 'bruno']).default('audit'),
  before: z.string().regex(/^[1-9]\d{0,18}$/).optional(),
}).strict()

export default defineEventHandler(async event => {
  noStore(event)
  const scope = await requireRequestSession(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isSafeInteger(id) || id <= 0) throw createError({ statusCode: 400, message: 'Invalid monitor ID' })
  const query = querySchema.safeParse(getQuery(event))
  if (!query.success) throw createError({ statusCode: 400, message: 'Invalid query' })

  const monitor = await prisma.monitor.findFirst({
    where: { id, workspaceId: scope.workspaceId, environmentId: scope.environmentId },
    select: { id: true },
  })
  if (!monitor) throw createError({ statusCode: 404, message: 'Monitor not found' })
  if (query.data.kind === 'bruno') return listMonitorBrunoRuns(prisma, scope, id, { limit: query.data.limit, before: query.data.before })
  if (query.data.before) throw createError({ statusCode: 400, message: 'Invalid query' })

  const rows = await prisma.visualCheckArtifact.findMany({
    where: { monitorId: id, viewportLabel: 'audit-report' },
    orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }],
    take: query.data.limit,
    select: { id: true, checkedAt: true, metrics: true },
  })
  return {
    ok: true,
    data: rows.map(row => {
      let report: any = null
      try {
        if (row.metrics && typeof row.metrics === 'object' && !Array.isArray(row.metrics)) {
          report = redactAuditReport(row.metrics as any)
        }
      } catch { report = null }
      return { id: String(row.id), checkedAt: row.checkedAt, score: report?.score ?? null, grade: report?.grade ?? null, report }
    }),
  }
})
