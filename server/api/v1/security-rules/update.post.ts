// 更新漏洞資料庫：預設讀本機策展 catalog；指定 live + sources 時，
// 另外從公開免金鑰的開源資安資料庫抓取（付費金鑰可選，加密存放）。
// dryRun=true 只回傳將新增／更新的規則，不寫入。
import { z } from 'zod'
import { prisma } from '~/server/utils/prisma'
import { securityRuleSchema, toRuleRow } from '~/server/utils/security-rule-input'
import { decryptSecret } from '~/server/utils/variables'
import catalog from '~/server/services/security-scan/catalog.json'
import catalogMeta from '~/server/services/security-scan/catalog-meta.json'
import { FEED_SOURCES, fetchFeed, type FeedSource } from '~/server/services/security-scan/feeds'

type Rule = z.infer<typeof securityRuleSchema>
const bodySchema = z.object({
  live: z.boolean().optional(),
  sources: z.array(z.enum(FEED_SOURCES)).max(FEED_SOURCES.length).optional(),
  dryRun: z.boolean().optional(),
}).strict()

async function readKey(settingKey: string): Promise<string | undefined> {
  const row = await prisma.setting.findUnique({ where: { key: settingKey }, select: { value: true } })
  if (!row?.value) return undefined
  try { return decryptSecret(row.value, `security-feed-${settingKey}`) } catch { return undefined }
}

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const raw = await readBody(event).catch(() => ({}))
  const parsed = bodySchema.safeParse(raw || {})
  if (!parsed.success) throw createError({ statusCode: 400, message: parsed.error.issues[0]?.message || 'Invalid update request' })

  const local = securityRuleSchema.array().safeParse(catalog)
  if (!local.success) throw createError({ statusCode: 500, message: 'Built-in catalog is invalid' })

  const candidates: Rule[] = [...local.data]
  let live: { fetchedAt: string; sources: Array<{ source: FeedSource; count: number; cached: boolean; error?: string }> } | undefined
  if (parsed.data.live && parsed.data.sources?.length) {
    const credentials = {
      nvdApiKey: await readKey('securityFeedNvdKey'),
      githubToken: await readKey('securityFeedGithubToken'),
    }
    const products = [...new Set(local.data.map(rule => rule.product).filter(Boolean))].slice(0, 10)
    live = { fetchedAt: new Date().toISOString(), sources: [] }
    for (const source of parsed.data.sources) {
      try {
        const result = await fetchFeed(source, products, credentials)
        const validated = securityRuleSchema.array().safeParse(result.rules)
        const rules = validated.success ? validated.data : []
        candidates.push(...rules)
        live.sources.push({ source, count: rules.length, cached: result.cached })
      } catch (error: any) {
        live.sources.push({ source, count: 0, cached: false, error: String(error?.message || error).slice(0, 160) })
      }
    }
  }

  // A later source must win for the same key; keep the first occurrence order.
  const unique = new Map<string, Rule>()
  for (const rule of candidates) if (!unique.has(rule.key)) unique.set(rule.key, rule)
  const rules = [...unique.values()]
  const existingRows = await prisma.securityRule.findMany({
    where: { workspaceId: scope.workspaceId, key: { in: rules.map(rule => rule.key) } },
    select: { key: true },
  })
  const existing = new Set(existingRows.map(row => row.key))
  const toCreate = rules.filter(rule => !existing.has(rule.key)).map(rule => ({ key: rule.key, source: rule.source, title: rule.title }))
  const toUpdate = rules.filter(rule => existing.has(rule.key)).map(rule => ({ key: rule.key, source: rule.source, title: rule.title }))

  if (parsed.data.dryRun) {
    return {
      ok: true, version: catalogMeta.version, dryRun: true,
      preview: { create: toCreate.length, update: toUpdate.length, samples: [...toCreate, ...toUpdate].slice(0, 10) },
      ...(live ? { live } : {}),
    }
  }

  for (const rule of rules) {
    const row = toRuleRow(rule, scope.workspaceId)
    if (existing.has(rule.key)) await prisma.securityRule.updateMany({ where: { workspaceId: scope.workspaceId, key: rule.key }, data: row })
    else await prisma.securityRule.create({ data: row })
  }

  return { ok: true, created: toCreate.length, updated: toUpdate.length, total: rules.length, version: catalogMeta.version, ...(live ? { live } : {}) }
})
