// 規則試算：只做本機安全字串＋版本上限比對，不發出任何請求、不寫入資料。
// 與掃描引擎共用 matchRuleSignature，避免試算結果與實際掃描不同。
import { z } from 'zod'
import { requireWorkspace } from '~/server/utils/workspace'
import { securityRuleSchema } from '~/server/utils/security-rule-input'
import { matchRuleSignature } from '~/server/services/security-scan/scan'

const input = securityRuleSchema.extend({ sample: z.string().max(20_000) }).strict()

export default defineEventHandler(async event => {
  await requireWorkspace(event, 'editor')
  const parsed = input.safeParse(await readBody(event))
  if (!parsed.success) {
    const detail = parsed.error.issues.slice(0, 3).map(issue => `${issue.path.join('.') || 'request'}: ${issue.message}`).join('; ')
    throw createError({ statusCode: 400, message: `Invalid rule test — ${detail}` })
  }
  const { sample, ...rule } = parsed.data
  return { ok: true, data: matchRuleSignature(rule, sample) }
})
