import { prisma } from '../../../../utils/prisma'
import { requirePlatformAdmin } from '../../../../utils/request-session'

const windows = new Map<string, { time: number; count: number }>()
const WINDOW_MS = 60_000
const PER_ADMIN = 10

/** Bounded manual retry of dead deliveries; resets the attempt counter to give a fresh window. */
export default defineEventHandler(async event => {
  const session = await requirePlatformAdmin(event)
  const id = BigInt(getRouterParam(event, 'id') || '')
  if (!Number.isSafeInteger(Number(id)) || id <= 0n) throw createError({ statusCode: 400, message: 'Invalid delivery ID' })

  const key = String(session.user.id)
  const now = Date.now(), window = windows.get(key)
  const current = window && now - window.time < WINDOW_MS ? window : { time: now, count: 0 }
  if (current.count >= PER_ADMIN) throw createError({ statusCode: 429, message: 'Too many retries; retry shortly' })
  current.count++
  windows.set(key, current)

  const updated = await prisma.notificationOutbox.updateMany({
    where: { id, status: 'dead' },
    data: { status: 'pending', attempts: 0, errorCode: null, nextAttemptAt: new Date(), completedAt: null, leaseOwner: null, leaseUntil: null },
  })
  if (!updated.count) throw createError({ statusCode: 409, message: 'Only failed deliveries can be retried' })
  return { ok: true, data: { queued: true } }
})
