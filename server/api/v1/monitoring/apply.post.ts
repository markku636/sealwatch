import { z } from 'zod'
import { prisma } from '../../../utils/prisma'
import { requireWorkspace } from '../../../utils/workspace'
import { declarativeDocumentSchema, applyDeclarative, documentIssues } from '../../../services/monitoring-as-code'
import { stopMonitorJob } from '../../../services/monitor/scheduler'

const bodySchema = z.object({
  document: declarativeDocumentSchema,
  activate: z.boolean().default(false),
}).strict()

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'owner')
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) {
    const detail = documentIssues(parsed.error)
    throw createError({ statusCode: 400, message: detail.message, data: { code: 'INVALID_DOCUMENT', issues: detail.issues } })
  }
  try {
    const result = await applyDeclarative(scope, parsed.data.document, { activate: parsed.data.activate }, prisma)
    const names = [...result.created, ...result.updated, ...result.unchanged]
    const rows = await prisma.monitor.findMany({ where: {
      workspaceId: scope.workspaceId, environmentId: scope.environmentId,
      name: { in: names },
    }, select: { id: true, name: true } })
    const ids = new Map(rows.map(row => [row.name, row.id]))
    const actionByName = new Map<string, string>([
      ...result.created.map(name => [name, 'create'] as const),
      ...result.updated.map(name => [name, 'update'] as const),
      ...result.unchanged.map(name => [name, 'nochange'] as const),
    ])
    for (const row of rows) {
      if (actionByName.get(row.name) !== 'nochange') stopMonitorJob(row.id)
    }
    const affected = names.map(name => ({ name, id: ids.get(name) ?? null, action: actionByName.get(name) || 'nochange' }))
    return { ok: true, data: { ...result, affected } }
  } catch (error: any) {
    throw createError({ statusCode: 400, message: String(error?.message || error).slice(0, 500) })
  }
})
