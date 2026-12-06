import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { requireRequestSession } from '../../../utils/request-session'
import { certificateCounts, certificateRow, filterCertificates } from '../../../../shared/certificate-overview'

// TLS 憑證總覽：只回整理過的欄位（不回整個 tlsInfo），限目前 workspace／environment。
const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(50),
  filter: z.enum(['all', 'soon', 'expired']).default('all'),
}).strict()

export default defineEventHandler(async event => {
  const scope = await requireRequestSession(event)
  const query = querySchema.safeParse(getQuery(event))
  if (!query.success) throw createError({ statusCode: 400, message: 'Invalid query' })

  const monitors = await prisma.monitor.findMany({
    where: { workspaceId: scope.workspaceId, environmentId: scope.environmentId, tlsInfo: { not: Prisma.DbNull } },
    select: { id: true, name: true, active: true, tlsInfo: true, configVersion: true, interval: true, timeout: true },
    orderBy: { id: 'asc' },
    take: 2000,
  })
  const now = new Date()
  const rows = monitors.flatMap(monitor => { const row = certificateRow(monitor, now); return row ? [row] : [] })
  return { ok: true, data: filterCertificates(rows, query.data.filter).slice(0, query.data.limit), counts: certificateCounts(rows) }
})
