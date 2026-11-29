import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../../utils/prisma'
import { requirePlatformAdmin } from '../../../../utils/request-session'
import { noStore } from '../../../../utils/no-store'

const bodySchema = z.object({
  olderThanDays: z.number().int().min(30).max(365),
  confirm: z.literal('CLEAN').optional(),
}).strict()

const MAX_DELETE = 1000

/** Bounded cleanup of finished delivery rows. Dry-run by default; no payloads are read or returned. */
export default defineEventHandler(async event => {
  noStore(event)
  await requirePlatformAdmin(event)
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, message: 'olderThanDays must be 30–365' })
  const cutoff = new Date(Date.now() - parsed.data.olderThanDays * 86_400_000)
  const where = {
    status: { in: ['delivered', 'cancelled', 'dead'] as string[] },
    completedAt: { lt: cutoff },
  }
  const preview = await prisma.notificationOutbox.count({ where })
  if (parsed.data.confirm !== 'CLEAN') return { ok: true, data: { dryRun: true, matched: preview, deleted: 0, maxPerRun: MAX_DELETE } }
  const deleted = await prisma.$executeRaw(Prisma.sql`
    DELETE FROM notification_outbox
    WHERE id IN (
      SELECT id FROM notification_outbox
      WHERE status IN ('delivered','cancelled','dead') AND completed_at < ${cutoff}
      ORDER BY id LIMIT ${MAX_DELETE}
    )
  `)
  return { ok: true, data: { dryRun: false, matched: preview, deleted, maxPerRun: MAX_DELETE } }
})
