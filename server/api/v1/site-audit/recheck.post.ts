// 單列重查：回傳與批次結果相同形狀的一列，讓展開面板就地更新。
// 與單筆 audit 共用容量守衛，不能靠新入口放寬限制。
import { z } from 'zod'
import { requireWorkspace } from '~/server/utils/workspace'
import { runSiteAudit, auditChecksSchema } from '~/server/services/site-audit/audit'
import { rowFromReport } from '~/server/services/site-audit/batch'
import { withAuditCapacity } from '~/server/services/site-audit/capacity'

const input = z.object({
  url: z.string().trim().url().max(8192),
  keyword: z.string().trim().min(1).max(200).optional(),
  checks: auditChecksSchema.optional(),
  linkLimit: z.number().int().min(1).max(20).optional(),
  expectedStatus: z.number().int().min(100).max(599).optional(),
}).strict()

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const parsed = input.safeParse(await readBody(event))
  if (!parsed.success) {
    const detail = parsed.error.issues.slice(0, 3).map(issue => `${issue.path.join('.') || 'request'}: ${issue.message}`).join('; ')
    throw createError({ statusCode: 400, message: `Invalid audit request — ${detail}` })
  }
  const row = await withAuditCapacity(scope.user.id, async () => rowFromReport(parsed.data.url, await runSiteAudit(parsed.data)))
  return { ok: true, data: row }
})
