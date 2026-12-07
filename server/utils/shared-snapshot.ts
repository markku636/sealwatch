// C11：唯讀分享快照的共用邏輯。
// 快照只放使用者主動分享的比對結果；網址一律去掉 query／hash（可能帶 token），內部監控名稱不外流。
import { randomBytes } from 'node:crypto'

export const SHARE_KINDS = ['site-compare', 'security-scan'] as const
export const SHARE_MAX_BYTES = 1024 * 1024
export const SHARE_TTL_DAYS = [1, 7, 30, 90] as const
// 一路吃到空白或引號為止（query 裡的逗號、括號也要一起去掉），再把句尾標點還回去
const URL_PATTERN = /https?:\/\/[^\s"'<>，。（）、「」]+/gi
const TRAILING = /[)\]}.,;:!?，。）、]+$/

export function newShareToken(): string { return randomBytes(24).toString('base64url') }
export const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/

/** 遞迴把字串裡的網址改成 origin＋pathname；鍵名 monitorName 換成固定字（內部命名不外流）。 */
export function redactSharePayload(value: unknown, key = ''): unknown {
  if (typeof value === 'string') {
    if (key === 'monitorName') return 'monitored'
    return redactUrls(value)
  }
  if (Array.isArray(value)) return value.map(item => redactSharePayload(item, key))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [redactUrls(k), redactSharePayload(v, k)]))
  return value
}

export function sharePublicUrl(origin: string, token: string): string {
  return `${origin.replace(/\/$/, '')}/share/${token}`
}

function redactUrls(text: string): string {
  return text.replace(URL_PATTERN, raw => {
    const tail = TRAILING.exec(raw)?.[0] || ''
    const candidate = tail ? raw.slice(0, -tail.length) : raw
    try { const url = new URL(candidate); return `${url.origin}${url.pathname.replace(/[)\]]+$/, '')}${tail}` } catch { return `[redacted-url]${tail}` }
  })
}
