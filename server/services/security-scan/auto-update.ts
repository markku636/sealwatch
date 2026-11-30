// 漏洞資料庫「自動更新」執行層：Nitro runtime 專用（可 import prisma / `~/`），
// 純設定與到期判斷拆到 auto-update-config.ts，讓 unit test 不必載入 DB 相依。
// 模組載入時不做任何抓取或寫庫；多 pod 冪等靠 Setting.lastRunAt 的 CAS（不加 migration）。
import { prisma } from '../../utils/prisma'
import { updateSecurityRuleDatabase } from './update-database'
import { AUTO_UPDATE_KEYS, normalizeAutoUpdateConfig, isAutoUpdateDue, type AutoUpdateConfig } from './auto-update-config'
import type { FeedSource } from './feeds'

export interface AutoUpdateResult {
  at: string
  durationMs: number
  workspaces: number
  sources: Array<{ source: FeedSource; count: number; cached: boolean; error?: string }>
  created: number
  updated: number
  errors: string[]
}

interface LiveSourceSummary {
  source: FeedSource
  count: number
  cached: boolean
  error?: string
}

// 共用 service 的回傳是 dryRun / 非 dryRun 的 union，這裡只取執行層需要的欄位。
interface UpdateOutcome {
  created?: number
  updated?: number
  live?: { sources: LiveSourceSummary[] }
}

let polling = false

/** 去掉 URL query 裡可能夾帶的 apiKey / token，錯誤訊息進 result 前先處理。 */
function redact(message: string): string {
  return message
    .replace(/([?&](?:apiKey|api_key|token|access_token|key|authorization)=)[^&\s]*/gi, '$1[redacted]')
    .slice(0, 200)
}

function safeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? 'unknown error')
  return redact(raw)
}

/** 讀三個設定 key，組出 raw 物件後交給純函式正規化（sources JSON.parse 失敗靜默）。 */
export async function readAutoUpdateConfig(): Promise<AutoUpdateConfig> {
  const rows = await prisma.setting.findMany({
    where: { key: { in: [AUTO_UPDATE_KEYS.enabled, AUTO_UPDATE_KEYS.intervalHours, AUTO_UPDATE_KEYS.sources] } },
  })
  const map = new Map(rows.map(row => [row.key, row.value]))

  let sources: unknown = undefined
  const rawSources = map.get(AUTO_UPDATE_KEYS.sources)
  if (rawSources != null) {
    try { sources = JSON.parse(rawSources) } catch { sources = undefined }
  }

  return normalizeAutoUpdateConfig({
    enabled: map.get(AUTO_UPDATE_KEYS.enabled),
    intervalHours: map.get(AUTO_UPDATE_KEYS.intervalHours),
    sources,
  })
}

/** 寫三個設定 key（type 'string'）；先正規化，保證入庫值永遠合法。
 *  接受 unknown：h3 readValidatedBody 推導出的型別可能為 partial，正規化會補齊。 */
export async function writeAutoUpdateConfig(config: unknown): Promise<void> {
  const normalized = normalizeAutoUpdateConfig(config)
  const entries: Array<[string, string]> = [
    [AUTO_UPDATE_KEYS.enabled, normalized.enabled ? 'true' : 'false'],
    [AUTO_UPDATE_KEYS.intervalHours, String(normalized.intervalHours)],
    [AUTO_UPDATE_KEYS.sources, JSON.stringify(normalized.sources)],
  ]
  for (const [key, value] of entries) {
    await prisma.setting.upsert({
      where: { key },
      update: { value },
      create: { key, value, type: 'string' },
    })
  }
}

/** 只回 lastRunAt / lastResult（parse 失敗 → null），永不回傳任何金鑰。 */
export async function readAutoUpdateStatus(): Promise<{ lastRunAt: string | null; lastResult: AutoUpdateResult | null }> {
  const rows = await prisma.setting.findMany({
    where: { key: { in: [AUTO_UPDATE_KEYS.lastRunAt, AUTO_UPDATE_KEYS.lastResult] } },
  })
  const map = new Map(rows.map(row => [row.key, row.value]))
  const lastRunAt = map.get(AUTO_UPDATE_KEYS.lastRunAt) ?? null

  let lastResult: AutoUpdateResult | null = null
  const rawResult = map.get(AUTO_UPDATE_KEYS.lastResult)
  if (rawResult != null) {
    try {
      const parsed = JSON.parse(rawResult)
      if (parsed && typeof parsed === 'object') lastResult = parsed as AutoUpdateResult
    } catch { lastResult = null }
  }

  return { lastRunAt, lastResult }
}

/**
 * 每分鐘由 plugin 呼叫一次。流程：本機旗標 → 開關 → 到期 → CAS 鎖 → 逐 workspace 更新 → 寫 lastResult。
 * lastRunAt 在 step 4 就寫入，即使全部來源失敗也不回滾，避免每分鐘重試打爆外部 API。
 */
export async function pollSecurityFeedAutoUpdate(): Promise<{ ran: boolean; reason?: string }> {
  if (polling) return { ran: false, reason: 'polling' }
  polling = true
  try {
    const config = await readAutoUpdateConfig()
    if (!config.enabled) return { ran: false, reason: 'disabled' } // 停用時不可寫任何 DB

    const status = await readAutoUpdateStatus()
    if (!isAutoUpdateDue(status.lastRunAt, config.intervalHours)) return { ran: false, reason: 'not-due' }

    // CAS 鎖：先確保 lastRunAt 列存在（併發 create 可能撞 unique，吞掉即可）。
    try {
      await prisma.setting.upsert({
        where: { key: AUTO_UPDATE_KEYS.lastRunAt },
        update: {},
        create: { key: AUTO_UPDATE_KEYS.lastRunAt, value: null, type: 'string' },
      })
    } catch { /* another pod created it in the same tick */ }

    const nowIso = new Date().toISOString()
    const cutoffIso = new Date(Date.now() - config.intervalHours * 3600_000).toISOString()
    // ISO 字典序＝時間序：只有「從沒跑過」或「上次早於 cutoff」才搶得到鎖。
    const claimed = await prisma.setting.updateMany({
      where: { key: AUTO_UPDATE_KEYS.lastRunAt, OR: [{ value: null }, { value: { lt: cutoffIso } }] },
      data: { value: nowIso },
    })
    if (claimed.count !== 1) return { ran: false, reason: 'claimed-elsewhere' }

    // 只更新「已初始化過」的 workspace，從沒用過掃描的不無預警寫入。
    const rows = await prisma.securityRule.findMany({ distinct: ['workspaceId'], select: { workspaceId: true } })
    const workspaceIds = rows.map(row => row.workspaceId)

    const startedAt = Date.now()
    const result: AutoUpdateResult = {
      at: new Date(startedAt).toISOString(),
      durationMs: 0,
      workspaces: workspaceIds.length,
      sources: [],
      created: 0,
      updated: 0,
      errors: [],
    }

    let capturedSources = false
    for (const workspaceId of workspaceIds) {
      try {
        const outcome = await updateSecurityRuleDatabase({
          workspaceId, live: true, sources: config.sources, dryRun: false,
        }) as UpdateOutcome
        result.created += Number(outcome.created) || 0
        result.updated += Number(outcome.updated) || 0
        // 記錄第一個 workspace 的 live.sources：feeds.ts 有 6h in-memory cache，
        // 後續 workspace 會是 cached:true，不會重複打外部 API。
        const liveSources = outcome.live?.sources
        if (!capturedSources && Array.isArray(liveSources)) {
          result.sources = liveSources.map(source => ({
            source: source.source,
            count: source.count,
            cached: source.cached,
            ...(source.error ? { error: redact(source.error) } : {}),
          }))
          capturedSources = true
        }
      } catch (error: unknown) {
        result.errors.push(safeErrorMessage(error))
      }
    }

    result.durationMs = Date.now() - startedAt
    const serialized = JSON.stringify(result)
    await prisma.setting.upsert({
      where: { key: AUTO_UPDATE_KEYS.lastResult },
      update: { value: serialized },
      create: { key: AUTO_UPDATE_KEYS.lastResult, value: serialized, type: 'string' },
    })

    return { ran: true }
  } finally {
    polling = false
  }
}
