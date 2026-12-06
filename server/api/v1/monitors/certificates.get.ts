import { z } from 'zod'
import { requireRequestSession } from '../../../utils/request-session'
import { certificateOverview } from '../../../utils/certificate-overview'

// TLS 憑證總覽。核心在 server/utils/certificate-overview.ts。
const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(50),
  filter: z.enum(['all', 'soon', 'expired']).default('all'),
}).strict()

export default defineEventHandler(async event => {
  const scope = await requireRequestSession(event)
  const query = querySchema.safeParse(getQuery(event))
  if (!query.success) throw createError({ statusCode: 400, message: 'Invalid query' })
  return certificateOverview(scope, query.data.filter, query.data.limit)
})
