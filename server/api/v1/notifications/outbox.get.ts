import { requirePlatformAdmin } from '../../../utils/request-session'

/** Bounded delivery log. Payloads are never returned — they may contain integration URLs. */
export default defineEventHandler(async (event) => {
  await requirePlatformAdmin(event)
  const query = getQuery(event)
  const status = typeof query.status === 'string' && ['pending', 'processing', 'delivered', 'cancelled', 'dead'].includes(query.status)
    ? query.status
    : undefined
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 25))
  const cursor = typeof query.cursor === 'string' && /^\d{1,20}$/.test(query.cursor) ? BigInt(query.cursor) : undefined
  const workspaceId = typeof query.workspaceId === 'string' && /^\d{1,10}$/.test(query.workspaceId) ? Number(query.workspaceId) : undefined

  const rows = await prisma.notificationOutbox.findMany({
    where: {
      ...(status ? { status } : {}),
      ...(cursor ? { id: { lt: cursor } } : {}),
      ...(workspaceId ? { workspaceId } : {}),
    },
    orderBy: { id: 'desc' },
    take: limit + 1,
    select: {
      id: true,
      workspaceId: true,
      eventType: true,
      status: true,
      attempts: true,
      errorCode: true,
      createdAt: true,
      completedAt: true,
      monitor: { select: { name: true } },
      notification: { select: { name: true } },
    },
  })
  const hasMore = rows.length > limit
  const page = hasMore ? rows[limit - 1] : undefined
  const shown = rows.slice(0, limit)
  const workspaceNames = new Map((await prisma.workspace.findMany({
    where: { id: { in: [...new Set(shown.map(row => row.workspaceId))] } },
    select: { id: true, name: true },
  })).map(item => [item.id, item.name]))
  return {
    ok: true,
    data: shown.map(row => ({
      id: String(row.id),
      workspace: workspaceNames.get(row.workspaceId) || String(row.workspaceId),
      eventType: row.eventType,
      status: row.status,
      attempts: row.attempts,
      error: typeof row.errorCode === 'string' && /^[A-Z0-9_]{1,64}$/.test(row.errorCode) ? row.errorCode : null,
      createdAt: row.createdAt.toISOString(),
      completedAt: row.completedAt?.toISOString() || null,
      monitor: row.monitor?.name || null,
      channel: row.notification?.name || null,
    })),
    page: { hasMore, nextCursor: hasMore && page ? String(page.id) : null },
  }
})
