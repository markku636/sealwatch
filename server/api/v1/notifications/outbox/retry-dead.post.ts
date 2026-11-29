import { Prisma } from '@prisma/client'
import { prisma } from '../../../../utils/prisma'
import { requirePlatformAdmin } from '../../../../utils/request-session'

const windows = new Map<string, { time: number; count: number }>()
const WINDOW_MS = 60_000
const PER_ADMIN = 5
const BATCH_LIMIT = 100

/** Requeue dead deliveries in one bounded batch after an integration endpoint recovers. */
export default defineEventHandler(async event => {
  const session = await requirePlatformAdmin(event)
  const key = String(session.user.id)
  const now = Date.now(), window = windows.get(key)
  const current = window && now - window.time < WINDOW_MS ? window : { time: now, count: 0 }
  if (current.count >= PER_ADMIN) throw createError({ statusCode: 429, message: 'Too many bulk retries; retry shortly' })
  current.count++
  windows.set(key, current)

  const queued = await prisma.$executeRaw(Prisma.sql`
    WITH targets AS (
      SELECT id FROM notification_outbox WHERE status='dead' ORDER BY id LIMIT ${BATCH_LIMIT}
    )
    UPDATE notification_outbox o
    SET status='pending', attempts=0, error_code=NULL,
        next_attempt_at=clock_timestamp(), completed_at=NULL,
        lease_owner=NULL, lease_until=NULL
    FROM targets t WHERE o.id=t.id
  `)
  return { ok: true, data: { queued } }
})
