import { z } from 'zod'

// S6：啟用／停用一個模板
const bodySchema = z.object({ active: z.boolean() }).strict()
export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const id = Number(getRouterParam(event, 'id'))
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!Number.isSafeInteger(id) || id <= 0 || !parsed.success) throw createError({ statusCode: 400, message: 'Invalid request' })
  const result = await prisma.securityTemplate.updateMany({ where: { id, workspaceId: scope.workspaceId }, data: { active: parsed.data.active } })
  if (!result.count) throw createError({ statusCode: 404, message: 'Template not found' })
  return { ok: true }
})
