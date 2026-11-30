// 更新漏洞資料庫：薄包裝，實際邏輯放在共用的
// server/services/security-scan/update-database.ts（供本 endpoint 與後續自動更新 scheduler 共用）。
import { z } from 'zod'
import { FEED_SOURCES } from '~/server/services/security-scan/feeds'
import { updateSecurityRuleDatabase } from '~/server/services/security-scan/update-database'

const bodySchema = z.object({
  live: z.boolean().optional(),
  sources: z.array(z.enum(FEED_SOURCES)).max(FEED_SOURCES.length).optional(),
  dryRun: z.boolean().optional(),
}).strict()

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const raw = await readBody(event).catch(() => ({}))
  const parsed = bodySchema.safeParse(raw || {})
  if (!parsed.success) throw createError({ statusCode: 400, message: parsed.error.issues[0]?.message || 'Invalid update request' })

  return updateSecurityRuleDatabase({ workspaceId: scope.workspaceId, ...parsed.data })
})
