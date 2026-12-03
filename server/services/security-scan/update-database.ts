// 更新漏洞資料庫的可重入 service：供「手動 update endpoint」與後續「自動更新 scheduler」共用，
// 避免兩份重複的 upsert／金鑰解密實作。預設讀本機策展 catalog；指定 live + sources 時，
// 另外從公開免金鑰的開源資安資料庫抓取（付費金鑰可選，加密存放）。
// dryRun=true 只回傳將新增／更新的規則，不寫入。
// 相對 import（不用 ~/ alias）：這個 service 之後也會被自動更新 scheduler 與
// 整合測試以 tsx 直接載入，Nitro 的 ~ alias 在那個情境無法解析。
import { z } from 'zod'
import { prisma } from '../../utils/prisma'
import { securityRuleSchema, toRuleRow } from '../../utils/security-rule-input'
import { decryptSecret } from '../../utils/variables'
import catalog from './catalog.json'
import catalogMeta from './catalog-meta.json'
import { FEED_SOURCES, fetchFeed, fetchEpssScores, type FeedSource } from './feeds'

type Rule = z.infer<typeof securityRuleSchema>

export interface UpdateSecurityRuleDatabaseOptions {
  workspaceId: number
  live?: boolean
  sources?: (typeof FEED_SOURCES)[number][]
  dryRun?: boolean
}

// 金鑰解密只有這一份；沿用既有 decryptSecret context `security-feed-<key>`。
// 由 update endpoint 與後續自動更新 scheduler 共用，不重複實作。
async function readFeedCredentials(settingKey: string): Promise<string | undefined> {
  const row = await prisma.setting.findUnique({ where: { key: settingKey }, select: { value: true } })
  if (!row?.value) return undefined
  try { return decryptSecret(row.value, `security-feed-${settingKey}`) } catch { return undefined }
}

export async function updateSecurityRuleDatabase(options: UpdateSecurityRuleDatabaseOptions) {
  const { workspaceId, live: wantLive, sources, dryRun } = options

  const local = securityRuleSchema.array().safeParse(catalog)
  if (!local.success) throw createError({ statusCode: 500, message: 'Built-in catalog is invalid' })

  const candidates: Rule[] = [...local.data]
  let live: { fetchedAt: string; sources: Array<{ source: FeedSource; count: number; cached: boolean; error?: string }> } | undefined
  if (wantLive && sources?.length) {
    const credentials = {
      nvdApiKey: await readFeedCredentials('securityFeedNvdKey'),
      githubToken: await readFeedCredentials('securityFeedGithubToken'),
    }
    const products = [...new Set(local.data.map(rule => rule.product).filter(Boolean))].slice(0, 10)
    live = { fetchedAt: new Date().toISOString(), sources: [] }
    for (const source of sources) {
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

  // EPSS 風險分數增強（免金鑰、只加到既有 detail 字串，不改 schema／DB）：
  // 從 CVE-based 規則抽 ID，分批查 FIRST EPSS，附加「EPSS x% / percentile y%」。
  // 失敗或缺資料都不影響規則本身。
  if (wantLive && candidates.length) {
    const cves = candidates.map(rule => {
      const match = /^([a-z]+)-?(CVE-\d{4}-\d+)$/.exec(rule.key)
      return match ? match[2] : /CVE-\d{4}-\d+/.exec(rule.key)?.[0] || ''
    }).filter(Boolean)
    try {
      const scores = await fetchEpssScores(cves)
      for (const rule of candidates) {
        const cve = /CVE-\d{4}-\d+/.exec(rule.key)?.[0]
        const score = cve ? scores[cve] : undefined
        if (!score || rule.detail.includes('EPSS ')) continue
        const pct = (score.epss * 100).toFixed(1)
        const percentile = (score.percentile * 100).toFixed(0)
        rule.detail = `${rule.detail}（EPSS ${pct}% · percentile ${percentile}%）`.slice(0, 4000)
      }
    } catch { /* 增強失敗不影響更新 */ }
  }

  // A later source must win for the same key; keep the first occurrence order.
  const unique = new Map<string, Rule>()
  for (const rule of candidates) if (!unique.has(rule.key)) unique.set(rule.key, rule)
  const rules = [...unique.values()]
  const existingRows = await prisma.securityRule.findMany({
    where: { workspaceId, key: { in: rules.map(rule => rule.key) } },
    select: { key: true },
  })
  const existing = new Set(existingRows.map(row => row.key))
  const toCreate = rules.filter(rule => !existing.has(rule.key)).map(rule => ({ key: rule.key, source: rule.source, title: rule.title }))
  const toUpdate = rules.filter(rule => existing.has(rule.key)).map(rule => ({ key: rule.key, source: rule.source, title: rule.title }))

  if (dryRun) {
    return {
      ok: true, version: catalogMeta.version, dryRun: true,
      preview: { create: toCreate.length, update: toUpdate.length, samples: [...toCreate, ...toUpdate].slice(0, 10) },
      ...(live ? { live } : {}),
    }
  }

  for (const rule of rules) {
    const row = toRuleRow(rule, workspaceId)
    if (existing.has(rule.key)) await prisma.securityRule.updateMany({ where: { workspaceId, key: rule.key }, data: row })
    else await prisma.securityRule.create({ data: row })
  }

  return { ok: true, created: toCreate.length, updated: toUpdate.length, total: rules.length, version: catalogMeta.version, ...(live ? { live } : {}) }
}
