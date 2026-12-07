import { SHARE_TOKEN_PATTERN } from '../../../utils/shared-snapshot'

// C11：撤銷分享連結（立即失效）。編輯者以上，只能撤銷自己工作區的連結。
export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const token = String(getRouterParam(event, 'token') || '')
  if (!SHARE_TOKEN_PATTERN.test(token)) throw createError({ statusCode: 400, message: 'Invalid token' })
  const result = await prisma.sharedSnapshot.updateMany({ where: { token, workspaceId: scope.workspaceId, revokedAt: null }, data: { revokedAt: new Date() } })
  if (!result.count) throw createError({ statusCode: 404, message: 'Share link not found' })
  return { ok: true }
})
