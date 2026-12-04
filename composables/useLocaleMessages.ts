/**
 * 73 個語言檔的懶載入器。
 *
 * Vite 的 import.meta.glob 會為每個 JSON 產生獨立 chunk；只有呼叫對應 loader 時才下載。
 * 因此 73 個語言都能生效，但初始 bundle 不會一次載入全部翻譯。
 *
 * @nuxtjs/i18n 的 langDir 在這個專案未正確註冊訊息（見 plugins/i18n-messages.ts），
 * 所以改用本 composable 直接 mergeLocaleMessage。
 */
type LocaleModule = { default?: Record<string, string> } | Record<string, string>

const localeModules = import.meta.glob<LocaleModule>('~/locales/*.json')

/** 由檔名建立 code → loader 對照（locales/zh-TW.json → zh-TW）。 */
function loaderMap(): Record<string, () => Promise<LocaleModule>> {
  const map: Record<string, () => Promise<LocaleModule>> = {}
  for (const [path, loader] of Object.entries(localeModules)) {
    const code = path.split('/').pop()!.replace(/\.json$/, '')
    map[code] = loader
  }
  return map
}

let cachedMap: Record<string, () => Promise<LocaleModule>> | undefined
function getLoaders() {
  if (!cachedMap) cachedMap = loaderMap()
  return cachedMap
}

export function hasLocaleMessages(code: string): boolean {
  return typeof getLoaders()[code] === 'function'
}

/**
 * 確保某語系的訊息已載入並合併到 i18n。
 * 已載入的語系直接跳過，避免重複 download / merge。
 */
export async function ensureLocaleMessages(code: string): Promise<boolean> {
  const i18n = (useNuxtApp() as any).$i18n
  if (!i18n || typeof i18n.mergeLocaleMessage !== 'function') return false
  const loader = getLoaders()[code]
  if (!loader) return false
  try {
    const mod = await loader()
    const messages = (mod && (mod as any).default) || (mod as Record<string, string>)
    if (messages && Object.keys(messages).length) {
      i18n.mergeLocaleMessage(code, messages)
      return true
    }
  } catch {
    // 單一語言載入失敗不影響其他語言，讓 i18n 走 fallbackLocale。
  }
  return false
}

/** 常用語言在 plugin 啟動時先載入，其餘按需。 */
export const PRIORITY_LOCALES = ['en', 'zh-TW', 'zh-CN', 'ja'] as const
