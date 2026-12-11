// server/services/security-scan/http-upgrade.ts
// I4：HTTP→HTTPS 升級檢查。目標是 https 時，另對同 host 的 http:// 送一次 GET（不跟轉址），
// 看它有沒有轉到 https。這是一次被動請求：同一支 SSRF 守衛（strictPrivate）、短逾時、不帶任何登入標頭。

import { executeHttpRequest } from '../monitor/checkers/http-request'

export interface HttpUpgradeProbeResult {
  status: number
  /** 3xx 的 Location 原值（未解析）。 */
  location?: string
}
export type HttpUpgradeProber = (url: string) => Promise<HttpUpgradeProbeResult>

/** 對 http:// 的探測逾時（秒）。 */
export const HTTP_UPGRADE_TIMEOUT_SECONDS = 3
const UA = 'SealWatch-SiteAudit/1.0'
const REDIRECT_STATUSES = new Set([301, 302, 307, 308])

export const defaultHttpUpgradeProber: HttpUpgradeProber = async url => {
  const response = await executeHttpRequest({
    url, method: 'GET', timeout: HTTP_UPGRADE_TIMEOUT_SECONDS, maxRedirects: 0, strictPrivate: true,
    headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,*/*' },
  }) as Awaited<ReturnType<typeof executeHttpRequest>> & { location?: string }
  return { status: response.status, ...(response.location ? { location: response.location } : {}) }
}

/** 目標的 http:// 對應網址（同 host、同 path／query）；不是預設 https 埠（自訂埠沒有對應的 80 埠）時回 null。 */
export function httpUpgradeProbeUrl(target: URL): URL | null {
  if (target.protocol !== 'https:' || target.port) return null
  const url = new URL(target.href)
  url.protocol = 'http:'
  url.username = ''
  url.password = ''
  url.hash = ''
  return url
}

const stripWww = (host: string): string => host.toLowerCase().replace(/\.$/, '').replace(/^www\./, '')

export interface HttpUpgradeVerdict {
  /** 301／302／307／308 且 Location 是 https、同 host（容許 www 與否的差異）。 */
  upgraded: boolean
  /** http 版本直接回 2xx 內容（明文提供）。 */
  servedInClear: boolean
  /** 5xx：伺服器暫時有問題，不下結論。 */
  inconclusive: boolean
}

export function evaluateHttpUpgrade(probe: HttpUpgradeProbeResult, probeUrl: URL): HttpUpgradeVerdict {
  if (probe.status >= 500) return { upgraded: false, servedInClear: false, inconclusive: true }
  if (probe.status >= 200 && probe.status < 300) return { upgraded: false, servedInClear: true, inconclusive: false }
  if (REDIRECT_STATUSES.has(probe.status) && probe.location) {
    try {
      const next = new URL(probe.location, probeUrl)
      const upgraded = next.protocol === 'https:' && stripWww(next.hostname) === stripWww(probeUrl.hostname)
      return { upgraded, servedInClear: false, inconclusive: false }
    } catch { /* Location 無法解析：視為沒有升級 */ }
  }
  return { upgraded: false, servedInClear: false, inconclusive: false }
}
