import { z } from 'zod'
import { newShareToken, redactSharePayload, sharePublicUrl, SHARE_MAX_BYTES, SHARE_TTL_DAYS } from '../../utils/shared-snapshot'

// C11：建立唯讀分享連結（目前只有網站比對結果）。編輯者以上；每個工作區最多 200 個有效連結。
const siteSchema = z.object({ url: z.string().url().max(2048) }).passthrough()
const common = {
  title: z.string().trim().min(1).max(200),
  ttlDays: z.number().int().refine(value => (SHARE_TTL_DAYS as readonly number[]).includes(value)).default(30),
}
const bodySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('site-compare'), ...common, payload: z.object({ baselineIndex: z.number().int().min(0).max(4), sites: z.array(siteSchema).min(2).max(5) }).strict() }).strict(),
  // 安全掃描報告：只收報告本身（分數、發現、TLS、攻擊面…），發現最多 200 筆
  z.object({ kind: z.literal('security-scan'), ...common, payload: z.object({ report: z.object({
    url: z.string().url().max(2048), score: z.number().min(0).max(100), grade: z.string().max(4), findings: z.array(z.object({ rule: z.string().max(300), severity: z.string().max(16) }).passthrough()).max(200),
  }).passthrough() }).strict() }).strict(),
])

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, message: parsed.error.issues[0]?.message || 'Invalid share request' })
  const payload = redactSharePayload(parsed.data.payload) as Record<string, unknown>
  if (Buffer.byteLength(JSON.stringify(payload)) > SHARE_MAX_BYTES) throw createError({ statusCode: 413, message: 'Snapshot is too large to share' })
  const now = new Date()
  // 順手清掉這個工作區過期／撤銷超過 7 天的快照（不另開排程）
  const stale = new Date(now.getTime() - 7 * 86_400_000)
  await prisma.sharedSnapshot.deleteMany({ where: { workspaceId: scope.workspaceId, OR: [{ expiresAt: { lt: stale } }, { revokedAt: { lt: stale } }] } })
  const active = await prisma.sharedSnapshot.count({ where: { workspaceId: scope.workspaceId, revokedAt: null, expiresAt: { gt: now } } })
  if (active >= 200) throw createError({ statusCode: 409, message: 'Too many active share links; revoke some first' })
  const token = newShareToken()
  const row = await prisma.sharedSnapshot.create({ data: {
    token, workspaceId: scope.workspaceId, createdBy: scope.user.id, kind: parsed.data.kind, title: parsed.data.title,
    payload: payload as any, expiresAt: new Date(now.getTime() + parsed.data.ttlDays * 86_400_000),
  } })
  return { ok: true, data: { token, url: sharePublicUrl(getRequestURL(event).origin, token), expiresAt: row.expiresAt } }
})
