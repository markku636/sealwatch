// 漏洞資料庫自動更新的「純設定」層：不載入任何 Nitro runtime 相依，
// 讓 `npm test`（tsx --test）可直接載入，也讓 API 與 scheduler 共用同一份正規化邏輯。
// 抓取／寫庫的執行層放在另一個 runtime 模組，這裡只負責設定值的驗證與到期判斷。
import { FEED_SOURCES, RECOMMENDED_FEED_SOURCES, type FeedSource } from './feeds'

export const AUTO_UPDATE_INTERVALS = [6, 12, 24, 168] as const
export type AutoUpdateInterval = (typeof AUTO_UPDATE_INTERVALS)[number]

export interface AutoUpdateConfig {
  enabled: boolean
  intervalHours: AutoUpdateInterval
  sources: FeedSource[]
}

export const DEFAULT_AUTO_UPDATE_CONFIG: AutoUpdateConfig = {
  enabled: false,
  intervalHours: 24,
  // 沒存過設定時的預設：常用必要的來源（見 feeds.ts RECOMMENDED_FEED_SOURCES），不是全部七個。
  sources: [...RECOMMENDED_FEED_SOURCES],
}

// 既有 Setting 表（key/value/type，無 workspaceId、無 migration）用的五個 key。
export const AUTO_UPDATE_KEYS = {
  enabled: 'securityFeedAutoUpdateEnabled',
  intervalHours: 'securityFeedAutoUpdateIntervalHours',
  sources: 'securityFeedAutoUpdateSources',
  lastRunAt: 'securityFeedAutoUpdateLastRunAt',
  lastResult: 'securityFeedAutoUpdateLastResult',
} as const

function defaultConfig(): AutoUpdateConfig {
  return { ...DEFAULT_AUTO_UPDATE_CONFIG, sources: [...DEFAULT_AUTO_UPDATE_CONFIG.sources] }
}

/** 把任意來源（DB 字串、API body、毀損資料）正規化為安全的設定，永不 throw。 */
export function normalizeAutoUpdateConfig(raw: unknown): AutoUpdateConfig {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaultConfig()
    const obj = raw as Record<string, unknown>

    // enabled 只接受布林 true 或字串 'true'，其餘一律視為關閉。
    const enabled = obj.enabled === true || obj.enabled === 'true'

    // intervalHours 必須是 AUTO_UPDATE_INTERVALS 之一（DB 存的是字串，故用 Number 轉），否則 24。
    let intervalHours: AutoUpdateInterval = 24
    const numericInterval = Number(obj.intervalHours)
    if (AUTO_UPDATE_INTERVALS.some(allowed => allowed === numericInterval)) {
      intervalHours = numericInterval as AutoUpdateInterval
    }

    // sources 必須是陣列：過濾出 FEED_SOURCES 內的值並去重；結果為空則回預設（建議來源）。
    let sources: FeedSource[] = [...DEFAULT_AUTO_UPDATE_CONFIG.sources]
    if (Array.isArray(obj.sources)) {
      const valid = new Set<string>(FEED_SOURCES as readonly string[])
      const filtered: FeedSource[] = []
      for (const value of obj.sources) {
        if (typeof value === 'string' && valid.has(value) && !filtered.includes(value as FeedSource)) {
          filtered.push(value as FeedSource)
        }
      }
      if (filtered.length > 0) sources = filtered
    }

    return { enabled, intervalHours, sources }
  } catch {
    return defaultConfig()
  }
}

/** 是否該再跑一次；lastRunAt 無效 / null 視為到期，intervalHours 非法視為 24。 */
export function isAutoUpdateDue(lastRunAt: string | null, intervalHours: number, now: Date = new Date()): boolean {
  const numericInterval = Number(intervalHours)
  const effective = Number.isFinite(numericInterval) && numericInterval > 0 ? numericInterval : 24
  if (!lastRunAt || typeof lastRunAt !== 'string') return true
  const parsed = Date.parse(lastRunAt)
  if (!Number.isFinite(parsed)) return true
  const nowMs = now instanceof Date && Number.isFinite(now.getTime()) ? now.getTime() : Date.now()
  return nowMs - parsed >= effective * 3600_000
}
