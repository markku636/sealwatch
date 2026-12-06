// D10：trace 串接的全域設定（setting 表既有 key-value，不新增欄位）。
// 每次 HTTP 檢查都會讀，所以快取 15 秒；讀失敗視為關閉，不影響檢查本身。
import { prisma } from './prisma'
import { TRACE_PROPAGATION_SETTING_KEY, TRACE_URL_TEMPLATE_SETTING_KEY, validTraceUrlTemplate } from '../../shared/trace-context'

const TTL_MS = 15_000
let cached: { at: number; enabled: boolean; template: string } | null = null

export async function traceSettings(): Promise<{ enabled: boolean; template: string }> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached
  try {
    const rows = await prisma.setting.findMany({ where: { key: { in: [TRACE_PROPAGATION_SETTING_KEY, TRACE_URL_TEMPLATE_SETTING_KEY] } }, select: { key: true, value: true } })
    const value = (key: string) => rows.find(row => row.key === key)?.value ?? ''
    const template = value(TRACE_URL_TEMPLATE_SETTING_KEY)
    cached = { at: Date.now(), enabled: value(TRACE_PROPAGATION_SETTING_KEY) === 'true', template: validTraceUrlTemplate(template) ? template : '' }
  } catch {
    cached = { at: Date.now(), enabled: false, template: '' }
  }
  return cached
}

/** 設定變更後立即生效（同一個 process）；其他 process 最多晚 15 秒。 */
export function clearTraceSettingsCache(): void { cached = null }
