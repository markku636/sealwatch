// server/api/v1/security-scan.post.ts
// 網站弱點掃描（on-demand）。被動模式任何人 editor 都能跑；
// active_light 一定要提出已經放在網站上的驗證 token，引擎本身也會再擋一次。

import { z } from 'zod'
import { requireWorkspace } from '../../utils/workspace'
import { runSecurityScan } from '../../services/security-scan/scan'
import { verifyOwnershipFor } from '../../services/security-scan/verify'
import { loadWorkspaceRules } from '../../services/security-scan/rules'
import { prisma } from '../../utils/prisma'
import { SECURITY_SCAN_PROFILES, SECURITY_SCAN_CATEGORIES, SECURITY_SCAN_SEVERITIES } from '../../../shared/types/security-scan'
import { evaluateGate, toSarif } from '../../../shared/security-gate'
import { decryptSecret } from '../../utils/variables'
import { loadTlsExpiryDays } from '../../utils/tls-expiry-settings'

const categorySchema = z.object(Object.fromEntries(
  SECURITY_SCAN_CATEGORIES.map(id => [id, z.boolean().optional()]),
) as Record<typeof SECURITY_SCAN_CATEGORIES[number], z.ZodOptional<z.ZodBoolean>>).strict()

const scanInput = z.object({
  url: z.string().trim().url().max(8192),
  profile: z.enum(SECURITY_SCAN_PROFILES).optional(),
  verify: z.object({
    method: z.enum(['dns-txt', 'well-known']),
    token: z.string().min(16).max(128),
  }).strict().optional(),
  categories: categorySchema.optional(),
  maxProbes: z.number().int().min(0).max(6).optional(),
  // P7-S1：同網域被動爬蟲（含起始頁 2–25 頁）
  crawl: z.object({ maxPages: z.number().int().min(2).max(25).optional() }).strict().optional(),
  // P7-S7：CI 閘門。給了 failOn 就在回應附 gate（passed／擋下的發現）；format=sarif 直接回 SARIF 2.1.0。
  failOn: z.enum(SECURITY_SCAN_SEVERITIES).optional(),
  ignoreRules: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
  format: z.enum(['json', 'sarif']).optional(),
  // S8：登入後掃描——指定目前環境的一個機密（值不會傳到瀏覽器，也不會出現在報告）
  auth: z.object({ header: z.enum(['authorization', 'cookie']), secret: z.string().min(1).max(128) }).strict().optional(),
}).strict()

const WINDOW_MS = 60_000
const PER_USER = 5
const MAX_ACTIVE = 2
const windows = new Map<number, { time: number; count: number }>()
let active = 0

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const parsed = scanInput.safeParse(await readBody(event))
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const field = issue?.path?.length ? issue.path.join('.') : 'body'
    throw createError({ statusCode: 400, message: `Invalid security scan request (${field}: ${issue?.message || 'invalid value'})` })
  }

  const now = Date.now()
  const existing = windows.get(scope.user.id)
  const window = existing && now - existing.time < WINDOW_MS ? existing : { time: now, count: 0 }
  if (window.count >= PER_USER || active >= MAX_ACTIVE) {
    throw createError({ statusCode: 429, message: 'Scan capacity reached; retry shortly' })
  }
  window.count++
  windows.set(scope.user.id, window)
  active++
  try {
    // P7-S3：手動掃描也比對工作區弱點資料庫（舊版完全沒用到）
    const rules = await loadWorkspaceRules(scope.workspaceId, prisma as any)
    const { failOn, ignoreRules, format, auth, ...scanRequest } = parsed.data
    let authInput: { header: 'authorization' | 'cookie'; value: string } | undefined
    if (auth) {
      const environment = await prisma.environment.findFirst({ where: { id: scope.environmentId, workspaceId: scope.workspaceId }, select: { secrets: true } })
      const sealed = (environment?.secrets as Record<string, string> | undefined)?.[auth.secret]
      if (!sealed || !Object.hasOwn(environment!.secrets as object, auth.secret)) throw createError({ statusCode: 400, message: 'Unknown secret in this environment' })
      const value = decryptSecret(sealed, `${scope.workspaceId}:${scope.environmentId}:${auth.secret}`)
      if (!value || /[\r\n]/.test(value) || value.length > 8192) throw createError({ statusCode: 400, message: 'The secret cannot be used as a header value' })
      authInput = { header: auth.header, value }
    }
    const report = await runSecurityScan({ ...scanRequest, ...(authInput ? { auth: authInput } : {}) }, {
      verifyOwnership: input => verifyOwnershipFor(input, scope.workspaceId),
      rules,
      // I6：憑證到期分級與到期通知、憑證總覽用同一組門檻
      tlsExpiryDays: await loadTlsExpiryDays(prisma as any),
      // S6：只在 active_light 才會用到（引擎自己判斷）；最多 50 個啟用中的模板
      templates: scanRequest.profile === 'active_light'
        ? (await prisma.securityTemplate.findMany({ where: { workspaceId: scope.workspaceId, active: true }, orderBy: { id: 'asc' }, take: 50, select: { compiled: true } })).map(row => row.compiled as any)
        : [],
    })
    const gate = failOn ? evaluateGate(report.findings, { failOn, ignoreRules }) : undefined
    if (format === 'sarif') {
      setHeader(event, 'content-type', 'application/sarif+json; charset=utf-8')
      const sarif = toSarif(report) as any
      if (gate) sarif.runs[0].properties.gate = gate
      return sarif
    }
    return { ok: true, data: gate ? { ...report, gate } : report }
  } finally {
    active--
  }
})
