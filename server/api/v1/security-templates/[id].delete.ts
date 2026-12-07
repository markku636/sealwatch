// S6：刪除一個模板
export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isSafeInteger(id) || id <= 0) throw createError({ statusCode: 400, message: 'Invalid template ID' })
  const result = await prisma.securityTemplate.deleteMany({ where: { id, workspaceId: scope.workspaceId } })
  if (!result.count) throw createError({ statusCode: 404, message: 'Template not found' })
  return { ok: true }
})
