import { SHARE_TOKEN_PATTERN } from '../../../utils/shared-snapshot'

// C11：公開讀取分享快照（不需登入）。到期、撤銷或 token 格式不對一律 404，不透露是哪一種。
export default defineEventHandler(async event => {
  const token = String(getRouterParam(event, 'token') || '')
  const notFound = () => createError({ statusCode: 404, message: 'This shared link does not exist or has expired' })
  if (!SHARE_TOKEN_PATTERN.test(token)) throw notFound()
  const row = await prisma.sharedSnapshot.findUnique({ where: { token }, select: { kind: true, title: true, payload: true, createdAt: true, expiresAt: true, revokedAt: true } })
  if (!row || row.revokedAt || row.expiresAt.getTime() <= Date.now()) throw notFound()
  setResponseHeader(event, 'cache-control', 'private, no-store')
  setResponseHeader(event, 'x-robots-tag', 'noindex, nofollow')
  return { ok: true, data: { kind: row.kind, title: row.title, payload: row.payload, createdAt: row.createdAt, expiresAt: row.expiresAt } }
})
