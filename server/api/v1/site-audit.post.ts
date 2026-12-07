import { z } from 'zod'
import { requireWorkspace } from '../../utils/workspace'
import { runSiteAudit, auditChecksSchema } from '../../services/site-audit/audit'
import { withAuditCapacity } from '../../services/site-audit/capacity'

const auditInput = z.object({
  url: z.string().trim().url().max(8192),
  keyword: z.string().trim().min(1).max(200).optional(),
  checks: auditChecksSchema.optional(),
  linkLimit: z.number().int().min(1).max(20).optional(),
  expectedStatus: z.number().int().min(100).max(599).optional(),
  lab: z.boolean().optional(),
})

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const parsed = auditInput.safeParse(await readBody(event))
  if (!parsed.success) {
    const detail = parsed.error.issues.slice(0, 3).map(issue => `${issue.path.join('.') || 'request'}: ${issue.message}`).join('; ')
    throw createError({ statusCode: 400, message: `Invalid audit request — ${detail}` })
  }
  const report = await withAuditCapacity(scope.user.id, () => runSiteAudit(parsed.data))
  return { ok: true, data: report }
})
