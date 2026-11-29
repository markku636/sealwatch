import { requirePlatformAdmin } from '../../../utils/request-session'

/** Per-channel delivery health, bounded and without payloads or integration URLs. */
export default defineEventHandler(async event => {
  await requirePlatformAdmin(event)
  const since = new Date(Date.now() - 24 * 60 * 60_000)
  const [channels, recent] = await Promise.all([
    prisma.notification.findMany({ select: { id: true, name: true, type: true, active: true }, orderBy: { id: 'asc' }, take: 200 }),
    prisma.notificationOutbox.findMany({
      where: { createdAt: { gte: since } }, orderBy: { id: 'desc' }, take: 2000,
      select: { id: true, notificationId: true, status: true, errorCode: true, createdAt: true },
    }),
  ])
  const latest = new Map<number, { status: string; error: string | null; at: string }>()
  const counts = new Map<number, { delivered: number; failed: number }>()
  for (const row of recent) {
    const count = counts.get(row.notificationId) || { delivered: 0, failed: 0 }
    if (row.status === 'delivered') count.delivered++
    else if (row.status === 'dead' || row.status === 'cancelled') count.failed++
    counts.set(row.notificationId, count)
    if (!latest.has(row.notificationId)) latest.set(row.notificationId, {
      status: row.status, error: typeof row.errorCode === 'string' && /^[A-Z0-9_]{1,64}$/.test(row.errorCode) ? row.errorCode : null,
      at: row.createdAt.toISOString(),
    })
  }
  return {
    ok: true,
    data: channels.map(channel => ({
      id: channel.id, name: channel.name, type: channel.type, active: channel.active,
      last: latest.get(channel.id) || null,
      delivered24h: counts.get(channel.id)?.delivered || 0,
      failed24h: counts.get(channel.id)?.failed || 0,
    })),
  }
})
