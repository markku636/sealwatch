/** Canonical setting key shared by the settings UI and the notification engine. */
export const TLS_EXPIRY_SETTING_KEY = 'tlsExpiryNotifyDays'
export const DEFAULT_TLS_EXPIRY_DAYS = [7, 14, 21]

/** Accept JSON arrays (current format) and legacy comma-separated values. */
export function parseTlsExpiryDays(value: unknown): number[] {
  let raw: unknown = value
  if (typeof value === 'string') {
    try {
      raw = JSON.parse(value)
    } catch {
      raw = value.split(',').map(item => Number(item.trim()))
    }
  }
  if (!Array.isArray(raw)) return [...DEFAULT_TLS_EXPIRY_DAYS]
  const days = [...new Set(raw
    .map(item => Number(item))
    .filter(item => Number.isInteger(item) && item > 0 && item <= 365))]
    .sort((a, b) => a - b)
  return days.length ? days : [...DEFAULT_TLS_EXPIRY_DAYS]
}

// I6：這組天數是「憑證到期」的唯一門檻來源 —— 到期通知（commit-result）、
// 安全掃描的 tls.cert.expiring 嚴重度、/monitors/certificates 的「即將到期」與顏色，全部由它推導。
// 改設定時三處同時改變；不要在別處另寫 7／14／30 之類的常數。

export type CertificateExpirySeverity = 'critical' | 'high' | 'medium'

/**
 * 依門檻天數（遞增）決定嚴重度：≤ 第一個門檻 critical、≤ 第二個 high、≤ 最大的那個 medium；超過最大門檻不報（null）。
 * 只設一個門檻時只有 critical；兩個時沒有 medium。已過期由呼叫端另外處理。
 */
export function certificateExpirySeverity(daysRemaining: number, days: unknown = DEFAULT_TLS_EXPIRY_DAYS): CertificateExpirySeverity | null {
  const thresholds = parseTlsExpiryDays(days)
  if (!Number.isFinite(daysRemaining)) return null
  if (daysRemaining <= thresholds[0]!) return 'critical'
  if (thresholds.length >= 2 && daysRemaining <= thresholds[1]!) return 'high'
  if (thresholds.length >= 3 && daysRemaining <= thresholds[thresholds.length - 1]!) return 'medium'
  return null
}

/** 憑證總覽用：`soonDays` 以內算「即將到期」，`urgentDays` 以內顯示紅色（對應 high 以上）。 */
export interface CertificateExpiryWindow {
  soonDays: number
  urgentDays: number
}

export function certificateExpiryWindow(days: unknown = DEFAULT_TLS_EXPIRY_DAYS): CertificateExpiryWindow {
  const thresholds = parseTlsExpiryDays(days)
  return { soonDays: thresholds[thresholds.length - 1]!, urgentDays: thresholds[Math.min(1, thresholds.length - 1)]! }
}

interface SettingReader {
  setting: { findUnique: (args: { where: { key: string } }) => Promise<{ value: string | null } | null> }
}

/** 讀全域設定（讀不到就用預設）；有監控自己的 tlsExpiryDays 時優先用它（與到期通知相同的規則）。 */
export async function loadTlsExpiryDays(db: SettingReader, monitorDays?: unknown): Promise<number[]> {
  if (Array.isArray(monitorDays) && monitorDays.length) return parseTlsExpiryDays(monitorDays)
  try {
    const setting = await db.setting.findUnique({ where: { key: TLS_EXPIRY_SETTING_KEY } })
    return parseTlsExpiryDays(setting?.value)
  } catch {
    return [...DEFAULT_TLS_EXPIRY_DAYS]
  }
}
