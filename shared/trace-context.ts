/**
 * W3C Trace Context（D10，參考 Datadog Synthetics ↔ APM 串接）：
 * HTTP 類檢查帶 `traceparent`，後端 APM（Tempo／Jaeger／Datadog／Elastic）就能把這次檢查串到自己的 trace；
 * 檢查結果帶 traceId，設定了「trace 網址範本」就能一鍵開啟。
 *
 * traceparent = 00-<32 hex trace-id>-<16 hex parent-id>-01（版本 00、sampled 旗標 01）。
 */
export const TRACE_PROPAGATION_SETTING_KEY = 'tracePropagation'
export const TRACE_URL_TEMPLATE_SETTING_KEY = 'traceUrlTemplate'
const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

/** 產生新的 traceparent；全為 0 的 id 依規範無效，重抽。random 可注入以便測試。 */
export function generateTraceparent(random: (size: number) => Uint8Array = size => crypto.getRandomValues(new Uint8Array(size))): { traceparent: string; traceId: string } {
  let traceId = '', spanId = ''
  do traceId = hex(random(16)); while (/^0+$/.test(traceId))
  do spanId = hex(random(8)); while (/^0+$/.test(spanId))
  return { traceparent: `00-${traceId}-${spanId}-01`, traceId }
}

export function traceIdFrom(traceparent: unknown): string | null {
  if (typeof traceparent !== 'string') return null
  const match = TRACEPARENT.exec(traceparent.trim().toLowerCase())
  return match && !/^0+$/.test(match[1]!) && !/^0+$/.test(match[2]!) ? match[1]! : null
}

/** 找使用者自訂的 traceparent（大小寫不分）；有的話不覆寫，結果沿用它的 trace id。 */
export function userTraceparent(headers: unknown): string | undefined {
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) return undefined
  for (const [name, value] of Object.entries(headers as Record<string, unknown>)) {
    if (name.toLowerCase() === 'traceparent' && typeof value === 'string') return value
  }
  return undefined
}

/** 範本必須是 http(s) 網址且含 `{traceId}`；空字串代表未設定。 */
export function validTraceUrlTemplate(template: unknown): boolean {
  if (typeof template !== 'string' || template.length > 500 || !template.includes('{traceId}')) return false
  try {
    const url = new URL(template.replaceAll('{traceId}', '0'))
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch { return false }
}

export function traceUrl(template: unknown, traceId: string | null | undefined): string | null {
  if (!traceId || !/^[0-9a-f]{32}$/.test(traceId) || !validTraceUrlTemplate(template)) return null
  return (template as string).replaceAll('{traceId}', traceId)
}

/**
 * 依開關補上 traceparent。使用者自訂的 traceparent 一律保留（不覆寫），並回報它的 trace id；
 * 關閉時不加 header，只回報使用者自訂的。
 */
export function applyTraceContext(headers: Record<string, string>, enabled: boolean, random?: (size: number) => Uint8Array): { headers: Record<string, string>; traceId: string | null } {
  const existing = userTraceparent(headers)
  if (existing !== undefined) return { headers, traceId: traceIdFrom(existing) }
  if (!enabled) return { headers, traceId: null }
  const generated = generateTraceparent(random)
  return { headers: { ...headers, traceparent: generated.traceparent }, traceId: generated.traceId }
}
