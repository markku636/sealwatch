import { prisma } from '~/server/utils/prisma'
import { suiteDTO } from '~/server/services/bruno/test-definition'

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'viewer')
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isSafeInteger(id) || id < 1) throw createError({ statusCode: 400, message: 'Invalid test suite id' })
  const row = await prisma.brunoTestSuite.findFirst({
    where: { id, workspaceId: scope.workspaceId, environmentId: scope.environmentId },
  })
  if (!row) throw createError({ statusCode: 404, message: 'Bruno test suite not found' })
  const definition = typeof row.definition === 'string' ? JSON.parse(row.definition) : row.definition
  // 所屬的 bruno-suite 監控（深層頁頁首連回去用；只給 id 與名稱）
  const monitor = row.monitorId ? await prisma.monitor.findFirst({
    where: { id: row.monitorId, workspaceId: scope.workspaceId, environmentId: scope.environmentId },
    select: { id: true, name: true },
  }) : null
  const canEditSource = event.context.authMethod === 'session' && ['owner', 'editor'].includes((scope as any).role)
  return { ok: true, data: { ...suiteDTO(row), monitor, steps: definition?.steps?.map((step: any) => ({
    path: step.path, name: step.name, method: step.method, extract: step.extract || [],
    ...(canEditSource ? { source: step.source || '' } : {}),
  })) || [] } }
})
