/**
 * TLS 憑證總覽（參考 UptimeRobot SSL monitoring、Datadog SSL test）。
 * 來源是 HTTP 檢查寫入 monitors.tls_info 的快取（server/utils/tls-cache.ts 的形狀）；
 * 剩餘天數一律用 validTo 對「現在」重算——快取裡的 daysRemaining 是檢查當下的值，可能已過時。
 */
export type CertificateFilter = 'all' | 'soon' | 'expired'

/**
 * I6：「即將到期」與紅色的天數由伺服器依 TLS 到期門檻設定推導（server/utils/tls-expiry-settings.ts 的
 * certificateExpiryWindow），API 會一併回傳；這裡不再寫死 30／14 天。
 */
export interface CertificateWindow {
  soonDays: number
  urgentDays: number
}

export interface CertificateRow {
  id: number
  name: string
  active: boolean
  host: string
  commonName: string
  issuer: string
  validTo: string
  daysRemaining: number
  expired: boolean
  valid: boolean
  selfSigned: boolean
  checkedAt: string | null
  /** 監控設定改過（configVersion 不同）或太久沒檢查：資料可能不是目前的憑證。 */
  stale: boolean
  /** I6：最新一份安全掃描報告的 TLS 等級（沒有安全報告為 null）。 */
  tlsGrade?: string | null
  /** I6：有安全掃描報告（可連到監控詳情的報告面板）。 */
  hasSecurityReport?: boolean
}

function text(value: unknown, max = 200): string { return typeof value === 'string' ? value.slice(0, max) : '' }
function date(value: unknown): Date | null {
  if (typeof value !== 'string' && !(value instanceof Date)) return null
  const parsed = new Date(value as string)
  return Number.isFinite(parsed.getTime()) ? parsed : null
}

/** `CN=example.com, O=Org` → `example.com`；沒有 CN 回空字串。 */
export function commonNameOf(distinguishedName: string): string {
  const match = /(?:^|,\s*)CN=([^,]+)/.exec(distinguishedName)
  return match ? match[1]!.trim() : ''
}

export function certificateRow(monitor: { id: number; name: string; active?: boolean; tlsInfo: unknown; configVersion?: number; interval?: number; timeout?: number }, now = new Date()): CertificateRow | null {
  const info = monitor.tlsInfo
  if (!info || typeof info !== 'object' || Array.isArray(info)) return null
  const cache = info as Record<string, unknown>
  const validTo = date(cache.validTo)
  if (!validTo) return null
  const checkedAt = date(cache.checkedAt)
  const issuer = text(cache.issuer), subject = text(cache.subject)
  const daysRemaining = Math.floor((validTo.getTime() - now.getTime()) / 86_400_000)
  const window = Math.min(86_400, Math.max(300, 2 * (Number(monitor.interval) || 60) + (Number(monitor.timeout) || 48))) * 1000
  const stale = !checkedAt || now.getTime() - checkedAt.getTime() > window
    || (monitor.configVersion !== undefined && cache.configVersion !== undefined && cache.configVersion !== monitor.configVersion)
  // 監控 URL 是加密的請求設定（不回給前端）；主機名稱取自憑證本身：第一個 SAN，沒有就用 CN。
  const san = Array.isArray(cache.subjectAltName) ? cache.subjectAltName.find((name): name is string => typeof name === 'string' && name.length > 0) : undefined
  const host = (san || commonNameOf(subject)).slice(0, 255)
  return {
    id: monitor.id, name: monitor.name, active: monitor.active !== false, host,
    commonName: commonNameOf(subject), issuer, validTo: validTo.toISOString(), daysRemaining,
    expired: validTo.getTime() <= now.getTime(), valid: cache.valid === true,
    selfSigned: !!subject && subject === issuer,
    checkedAt: checkedAt?.toISOString() ?? null, stale,
  }
}

export function filterCertificates(rows: CertificateRow[], filter: CertificateFilter, window: CertificateWindow): CertificateRow[] {
  const kept = filter === 'expired' ? rows.filter(row => row.expired)
    : filter === 'soon' ? rows.filter(row => !row.expired && row.daysRemaining <= window.soonDays)
      : rows
  return [...kept].sort((a, b) => a.daysRemaining - b.daysRemaining || a.name.localeCompare(b.name) || a.id - b.id)
}

/** 顏色分級：已過期／urgentDays 內 danger、soonDays 內 warning，其餘 success（預設門檻 7／14／21 → 14 天內紅、21 天內黃）。 */
export function certificateTone(row: Pick<CertificateRow, 'expired' | 'daysRemaining'>, window: CertificateWindow): 'danger' | 'warning' | 'success' {
  return row.expired || row.daysRemaining <= window.urgentDays ? 'danger' : row.daysRemaining <= window.soonDays ? 'warning' : 'success'
}

export function certificateCounts(rows: CertificateRow[], window: CertificateWindow): Record<CertificateFilter, number> {
  return { all: rows.length, soon: filterCertificates(rows, 'soon', window).length, expired: filterCertificates(rows, 'expired', window).length }
}
