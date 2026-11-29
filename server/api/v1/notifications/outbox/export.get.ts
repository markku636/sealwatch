import { requirePlatformAdmin } from '../../../../utils/request-session'

function cell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

/** Bounded CSV export of the delivery log; payloads and integration URLs are never included. */
export default defineEventHandler(async event => {
  await requirePlatformAdmin(event)
  const query = getQuery(event)
  const status = typeof query.status === 'string' && ['pending', 'processing', 'delivered', 'cancelled', 'dead'].includes(query.status) ? query.status : undefined
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 120) : ''
  const eventType = typeof query.eventType === 'string' && /^[a-z-]{1,32}$/.test(query.eventType) ? query.eventType : undefined
  const rows = await prisma.notificationOutbox.findMany({
    where: {
      ...(status ? { status } : {}),
      ...(eventType ? { eventType } : {}),
      ...(search ? { OR: [
        { monitor: { name: { contains: search, mode: 'insensitive' as const } } },
        { notification: { name: { contains: search, mode: 'insensitive' as const } } },
      ] } : {}),
    },
    orderBy: { id: 'desc' }, take: 500,
    select: {
      id: true, eventType: true, status: true, attempts: true, errorCode: true,
      createdAt: true, completedAt: true,
      monitor: { select: { name: true } }, notification: { select: { name: true } },
    },
  })
  const lines = [
    ['id', 'createdAt', 'monitor', 'channel', 'eventType', 'status', 'attempts', 'error', 'completedAt'].join(','),
    ...rows.map(row => [
      row.id, row.createdAt.toISOString(), row.monitor?.name || '', row.notification?.name || '',
      row.eventType, row.status, row.attempts, row.errorCode || '', row.completedAt?.toISOString() || '',
    ].map(cell).join(',')),
  ]
  setHeader(event, 'content-type', 'text/csv; charset=utf-8')
  setHeader(event, 'content-disposition', `attachment; filename="notification-deliveries-${Date.now()}.csv"`)
  setHeader(event, 'cache-control', 'no-store')
  return lines.join('\n')
})
