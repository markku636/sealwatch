// 更新漏洞資料庫：預設讀本機策展 catalog；指定 live + sources 時，
// 另外從公開免金鑰的開源資安資料庫抓取（付費金鑰可選，加密存放）。
import { z } from 'zod'
import { prisma } from '~/server/utils/prisma'
import { securityRuleSchema, toRuleRow } from '~/server/utils/security-rule-input'
import { decryptSecret } from '~/server/utils/variables'
import catalog from '~/server/services/security-scan/catalog.json'
import catalogMeta from '~/server/services/security-scan/catalog-meta.json'
import { FEED_SOURCES, fetchFeed, type FeedSource } from '~/server/services/security-scan/feeds'

const bodySchema = z.object({
  live: z.boolean().optional(),
  sources: z.array(z.enum(FEED_SOURCES)).max(FEED_SOURCES.length).optional(),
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
  if (!parsed.success) {
    throw createError({ statusCode: 400, message: parsed.error.issues[0]?.message || 'Invalid update request' })
  }

  const local = securityRuleSchema.array().safeParse(catalog)
  if (!local.success) throw createError({ statusCode: 500, message: 'Built-in catalog is invalid' })

  let created = 0, updated = 0
  const upsert = async (input: z.infer<typeof securityRuleSchema>) => {
    const row = toRuleRow(input, scope.workspaceId)
    const existing = await prisma.securityRule.findUnique({
      where: { workspaceId_key: { workspaceId: scope.workspaceId, key: input.key } }, select: { id: true },
    })
    if (existing) { await prisma.securityRule.update({ where: { id: existing.id }, data: row }); updated++ }
    else { await prisma.securityRule.create({ data: row }); created++ }
  }

  for (const rule of local.data) await upsert(rule)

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
        for (const rule of rules) await upsert(rule)
        live.sources.push({ source, count: rules.length, cached: result.cached })
      } catch (error: any) {
        live.sources.push({ source, count: 0, cached: false, error: String(error?.message || error).slice(0, 160) })
      }
    }
  }

  return { ok: true, created, updated, total: local.data.length, version: catalogMeta.version, ...(live ? { live } : {}) }
})
