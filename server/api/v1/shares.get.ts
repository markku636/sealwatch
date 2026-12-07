import { sharePublicUrl } from '../../utils/shared-snapshot'

// C11：工作區目前有效的分享連結（不含快照內容）。
export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'viewer')
  const rows = await prisma.sharedSnapshot.findMany({
    where: { workspaceId: scope.workspaceId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' }, take: 200,
    select: { token: true, kind: true, title: true, createdAt: true, expiresAt: true, createdBy: true },
  })
  const origin = getRequestURL(event).origin
  return { ok: true, data: rows.map(row => ({ ...row, url: sharePublicUrl(origin, row.token) })) }
})
