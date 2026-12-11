// server/services/security-scan/scan.ts
// 網站弱點／滲透檢查引擎。設計參考 markku636/ai-security-monitor 的 webscan：
//   - 兩層 profile：passive（瀏覽器等級請求）／active_light（需驗證擁有權才做的安全探測）
//   - finding 格式仿 OCSF：severity / rule / key / recommendation / location / evidence / cwe / refs / tags
//   - 不做注入、模糊測試、DoS；不送資料給第三方；所有請求都強制 deny 私網／metadata 位址。
// 被動指紋的結果只陳述「看到什麼版本」，不聲稱未經驗證的 CVE；內建的小目錄才給 CVE 參考。

import { buildAttackSurface, type SurfacePage } from './surface'
import { cspHasFrameAncestors, evaluateCsp } from './csp'
import { runTemplates } from './templates'
import { lookup, resolveMx, resolveTxt } from 'node:dns/promises'
import { isIP } from 'node:net'
import type {
  SecurityFinding, SecurityScanCategory, SecurityScanInput, SecurityScanProfile,
  SecurityScanReport, SecurityScanSeverity, SecurityScanFingerprint, SecurityRule,
} from '../../../shared/types/security-scan'
import { SECURITY_SCAN_SEVERITIES } from '../../../shared/types/security-scan'
import type { AuditFetchResult, AuditFetcher } from '../site-audit/audit'
import { defaultAuditFetcher, createAuditFetcher } from '../site-audit/audit'
import { defaultTlsProber, type TlsProber } from './tls-probe'
import { gradeTls } from './tls-grade'
import { defaultHttpUpgradeProber, evaluateHttpUpgrade, httpUpgradeProbeUrl, type HttpUpgradeProber } from './http-upgrade'
import { mixedContentFindings } from './mixed-content'
import { cveIdsOf, isKnownExploited, kevSeverity, knownExploitedCves, MAX_SCAN_RULES } from './rules'
import type { SecurityCertificateInfo, SecurityTlsSummary } from '../../../shared/types/security-scan'
import { dnsFindings } from './dns'
import { certificateExpirySeverity } from '../../utils/tls-expiry-settings'
import { crawlSameSite, CRAWL_DEFAULT_PAGES, CRAWL_MAX_PAGES } from './crawl'
import { HttpCheckError, isForbiddenAddress } from '../monitor/checkers/http-request'

export { SECURITY_SCAN_SEVERITIES }

export const SEVERITY_RANK: Record<SecurityScanSeverity, number> = {
  info: 0, low: 1, medium: 2, high: 3, critical: 4,
}
const PENALTY: Record<SecurityScanSeverity, number> = {
  info: 0, low: 2, medium: 6, high: 14, critical: 30,
}
const MAX_FINDINGS = 100
const MAX_PROBES = 6
const METADATA_HOSTS = new Set(['metadata.google.internal', 'metadata.google', 'instance-data.ec2.internal', 'metadata.azure.internal'])

export interface SecurityScanDeps {
  fetcher?: AuditFetcher
  lookupFn?: typeof lookup
  resolveTxtFn?: typeof resolveTxt
  resolveMxFn?: typeof resolveMx
  resolveCaaFn?: import('./dns').DnsDeps['resolveCaaFn']
  /** S6：工作區啟用中的模板（只在 active_light 執行）。 */
  templates?: import('./templates').CompiledTemplate[]
  /** 由 API 注入：只有持有該 host 的驗證 token 才回 true。引擎本身不信任 input.verify。 */
  verifyOwnership?: (input: SecurityScanInput) => Promise<boolean>
  /** TLS 版本探測；可注入以便測試，不注入時用釘 IP 的 handshake。 */
  tlsProber?: TlsProber
  /** I4：對 http:// 的升級探測；可注入以便測試。有注入 fetcher 但沒注入它時不送這個請求（測試不碰真網路）。 */
  httpUpgradeProber?: HttpUpgradeProber
  now?: Date
  /** 由 workspace 規則庫注入；每條規則都附來源，報告會一併呈現。 */
  rules?: SecurityRule[]
  /** 爬蟲總時間上限（毫秒）；測試用，預設 30 秒。 */
  crawlDeadlineMs?: number
  /** I6：憑證到期門檻（tls-expiry-settings 的設定值）；不給就用預設。 */
  tlsExpiryDays?: number[]
}

type FindingInput = Omit<SecurityFinding, 'key'>

function normalizedHost(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '')
}

function clip(value: unknown, max = 300): string {
  return typeof value === 'string' ? value.slice(0, max) : value == null ? '' : String(value).slice(0, max)
}

/** 與 site-audit 相同的 protection：即使一般 HTTP checker 允許私網，弱點檢查也永遠不准打內網。 */
async function assertPublicDestination(url: URL, lookupFn: typeof lookup): Promise<void> {
  if (!['http:', 'https:'].includes(url.protocol) || url.href.length > 8192) throw new HttpCheckError('CONFIG_ERROR')
  const host = normalizedHost(url)
  if (!host || METADATA_HOSTS.has(host) || url.username || url.password) throw new HttpCheckError('DESTINATION_DENIED')
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookupFn(host, { all: true })
  if (!addresses.length || addresses.some(({ address }) => isForbiddenAddress(address, false))) throw new HttpCheckError('DESTINATION_DENIED')
}

function hostMatches(certNames: string[], host: string): boolean {
  if (!certNames.length) return true
  return certNames.some(name => name === host || name.startsWith('*.') && host.endsWith(name.slice(1)))
}

/** 只收錄能在公開文件查到、且可從被動指紋可靠判定的舊版本；其餘版本只回「資訊揭露」。 */
const VERSION_RULES: Array<{
  id: string
  pattern: RegExp
  vulnerable: (version: string) => boolean
  severity: SecurityScanSeverity
  title: string
  cve?: string
  refs: string[]
}> = [
  {
    id: 'fingerprint.jquery.outdated',
    pattern: /jquery[-/]v?(\d+)\.(\d+)(?:\.(\d+))?/i,
    vulnerable: (version) => {
      const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number)
      return major < 3 || major === 3 && (minor < 5 || minor === 5 && patch < 1)
    },
    severity: 'high',
    title: '疑似使用含已知 XSS 漏洞的舊版 jQuery',
    cve: 'CVE-2020-11022 / CVE-2020-11023',
    refs: ['https://nvd.nist.gov/vuln/detail/CVE-2020-11022', 'https://jquery.com/download/'],
  },
]

function fingerprintFrom(page: AuditFetchResult, inputUrl: string): { fingerprint: SecurityScanFingerprint; findings: FindingInput[] } {
  const headers = Object.fromEntries(Object.entries(page.headers).map(([key, value]) => [key.toLowerCase(), value]))
  const html = page.body.slice(0, 262144)
  const title = /<title[^>]*>([\s\S]{1,300}?)<\/title>/i.exec(html)?.[1]?.replace(/<[^>]+>/g, '').trim() || null
  const technologies: string[] = []
  const findings: FindingInput[] = []
  const addTech = (name: string) => { if (!technologies.includes(name)) technologies.push(name) }

  if (/__NEXT_DATA__|_next\/static/i.test(html)) addTech('Next.js')
  if (/wp-content\/|wp-includes\//i.test(html)) addTech('WordPress')
  if (/id="__nuxt"|__NUXT__/i.test(html)) addTech('Nuxt')
  if (/<script[^>]+src="[^"]*\/vue(?:\.min)?\.js/i.test(html)) addTech('Vue')
  if (/react|react-dom/i.test(html) && !technologies.includes('Next.js')) addTech('React')
  if (/(?:asp\.net|__VIEWSTATE)/i.test(html)) addTech('ASP.NET')

  const disclosed: string[] = []
  for (const [header, label] of [['server', 'Server'], ['x-powered-by', 'X-Powered-By'], ['x-aspnet-version', 'X-AspNet-Version'], ['x-generator', 'X-Generator']] as const) {
    if (headers[header]) {
      disclosed.push(`${label}: ${clip(headers[header], 120)}`)
      addTech(label)
    }
  }
  if (disclosed.length) findings.push({
    rule: 'fingerprint.version_disclosure', category: 'fingerprint', severity: 'info',
    title: '回應標頭揭露技術或版本', detail: disclosed.join('；'),
    recommendation: '移除或遮蔽 Server / X-Powered-By / X-AspNet-Version 等工作階段標頭，降低針對性攻擊的成功率。',
    location: { url: inputUrl }, evidence: { headers: disclosed.join('；') },
    cwe: ['CWE-200'], refs: ['https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/01-Information_Gathering/08-Fingerprint_Web_Server'], tags: ['passive', 'recon'],
  })

  for (const rule of VERSION_RULES) {
    const match = rule.pattern.exec(html) || rule.pattern.exec(Object.values(headers).join(' '))
    if (!match?.[1] || !rule.vulnerable(match[1])) continue
    findings.push({
      rule: rule.id, category: 'fingerprint', severity: rule.severity,
      title: rule.title, detail: `從頁面／標頭識別到版本 ${match[1]}；${rule.cve || '舊版本'}。`,
      recommendation: '升級到該專案目前支援的修補版本，並重新掃描確認版本已更新。',
      location: { url: inputUrl }, evidence: { version: match[1], source: 'fingerprint' },
      cwe: ['CWE-1104'], refs: rule.refs, tags: ['passive', 'version', ...(rule.cve ? ['cve'] : [])],
    })
  }

  return {
    fingerprint: {
      status: page.status, title, server: headers.server ? clip(headers.server, 200) : null,
      technologies, finalUrl: page.finalUrl, redirects: Math.max(0, (page.redirectChain?.length || 0)),
    },
    findings,
  }
}

function parseHsts(value: string): { maxAge: number; includeSubDomains: boolean; preload: boolean } {
  const directives = value.split(';').map(part => part.trim().toLowerCase())
  return {
    maxAge: Number(/max-age\s*=\s*"?(\d+)/i.exec(value)?.[1] ?? 0),
    includeSubDomains: directives.includes('includesubdomains'),
    preload: directives.includes('preload'),
  }
}

function headerFindings(headers: Record<string, string>, isHttps: boolean, url: string): FindingInput[] {
  const lower = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]))
  const out: FindingInput[] = []
  const missing = (header: string, label: string, severity: SecurityScanSeverity, rule: string, recommendation: string, refs: string[]) => {
    if (lower[header]) return
    if (!isHttps && header === 'strict-transport-security') return
    out.push({
      rule, category: 'headers', severity, title: `缺少 ${label}`,
      detail: `回應沒有 ${label} 標頭。`, recommendation,
      location: { url }, evidence: { header }, cwe: ['CWE-693'], refs, tags: ['passive', 'header'],
    })
  }
  // 只有 Report-Only 時另報一筆（evaluateCsp），不再算成「缺少 CSP」
  if (!lower['content-security-policy-report-only']) missing('content-security-policy', 'Content-Security-Policy', 'medium', 'headers.csp.missing',
    '加入以 default-src \'self\' 為基礎的 CSP，並逐步移除 unsafe-inline。', ['https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP'])
  missing('x-content-type-options', 'X-Content-Type-Options', 'low', 'headers.nosniff.missing',
    '設定 X-Content-Type-Options: nosniff，避免瀏覽器猜錯內容類型。', ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/X-Content-Type-Options'])
  // CSP frame-ancestors 等同 X-Frame-Options（新瀏覽器以它為準），有就不報
  if (!cspHasFrameAncestors(lower['content-security-policy'])) missing('x-frame-options', 'X-Frame-Options', 'medium', 'headers.frame.missing',
    '設定 X-Frame-Options: DENY 或 CSP frame-ancestors，避免 clickjacking。', ['https://owasp.org/www-community/attacks/Clickjacking'])
  missing('referrer-policy', 'Referrer-Policy', 'low', 'headers.referrer.missing',
    '設定 Referrer-Policy: strict-origin-when-cross-origin，減少 URL 資訊外洩。', ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Referrer-Policy'])
  missing('permissions-policy', 'Permissions-Policy', 'info', 'headers.permissions.missing',
    '用 Permissions-Policy 關閉用不到的瀏覽器功能（camera、geolocation 等）。', ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Permissions-Policy'])

  // I4：跨來源隔離標頭（只有 info，不扣分）
  missing('cross-origin-opener-policy', 'Cross-Origin-Opener-Policy', 'info', 'headers.coop.missing',
    '需要隔離瀏覽情境（防 Spectre 類側信道、避免被 window.opener 操控）時，設定 Cross-Origin-Opener-Policy: same-origin。', ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cross-Origin-Opener-Policy'])
  missing('cross-origin-resource-policy', 'Cross-Origin-Resource-Policy', 'info', 'headers.corp.missing',
    '不打算讓其他網站嵌入的資源，設定 Cross-Origin-Resource-Policy: same-origin（或 same-site）。', ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cross-Origin-Resource-Policy'])
  // X-XSS-Protection: 0 是現行建議值（明確關閉有漏洞的舊式過濾器），只有開著才算過時
  const xssProtection = lower['x-xss-protection']
  if (xssProtection !== undefined && xssProtection.trim() !== '0') out.push({
    rule: 'headers.xss_protection.legacy', category: 'headers', severity: 'info',
    title: '使用已廢棄的 X-XSS-Protection', detail: `目前值為「${clip(xssProtection, 80)}」；現代瀏覽器已移除這個過濾器，舊瀏覽器上的 XSS Auditor 反而可能被利用。`,
    recommendation: '改設 X-XSS-Protection: 0（或移除），並用 Content-Security-Policy 防範 XSS。',
    location: { url }, evidence: { header: 'x-xss-protection', value: clip(xssProtection, 80) }, cwe: ['CWE-693'],
    refs: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/X-XSS-Protection'], tags: ['passive', 'header'],
  })
  // CORS：只看這次回應本來就帶的標頭，不送 Origin 探測（所以抓不到「反射任意 Origin」）
  const acao = lower['access-control-allow-origin']?.trim().toLowerCase()
  if (acao && (acao === '*' || acao === 'null') && lower['access-control-allow-credentials']?.trim().toLowerCase() === 'true') out.push({
    rule: 'headers.cors.permissive', category: 'headers', severity: 'medium',
    title: 'CORS 設定過寬', detail: `Access-Control-Allow-Origin: ${acao} 同時允許帶憑證（Access-Control-Allow-Credentials: true）；${acao === 'null' ? '任何沙盒 iframe 或本機檔案都能以 null origin 讀取帶登入狀態的回應' : '雖然瀏覽器會拒絕「* 加憑證」，但這代表伺服器端的 origin 檢查沒有正確設定，改成反射 Origin 時就會變成可被任意網站讀取'}。`,
    recommendation: '把 Access-Control-Allow-Origin 限制為明確的信任網站清單；需要帶憑證時不要用 * 或 null。',
    location: { url }, evidence: { allowOrigin: acao, allowCredentials: true }, cwe: ['CWE-942'],
    refs: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS', 'https://owasp.org/www-community/attacks/CORS_OriginHeaderScrutiny'], tags: ['passive', 'header', 'cors'],
  })

  const hsts = lower['strict-transport-security']
  if (isHttps && hsts) {
    const { maxAge, includeSubDomains, preload } = parseHsts(hsts)
    if (maxAge < 15552000) out.push({
      rule: 'headers.hsts.short', category: 'headers', severity: 'low',
      title: 'HSTS max-age 過短', detail: `目前 max-age=${maxAge} 秒，建議至少 180 天。`,
      recommendation: '將 max-age 提升至 15552000（180 天）以上，並確認 subdomains 設定符合需求。',
      location: { url }, evidence: { maxAge }, cwe: ['CWE-319'], refs: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Strict-Transport-Security'], tags: ['passive', 'header'],
    })
    if (!includeSubDomains) out.push({
      rule: 'headers.hsts.no_subdomains', category: 'headers', severity: 'low',
      title: 'HSTS 沒有涵蓋子網域', detail: 'Strict-Transport-Security 沒有 includeSubDomains；子網域仍可被降級成 HTTP，並可能藉此竊取或覆寫上層網域的 cookie。',
      recommendation: '確認所有子網域都支援 HTTPS 後，在 HSTS 加上 includeSubDomains。',
      location: { url }, evidence: { includeSubDomains: false }, cwe: ['CWE-319'], refs: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Strict-Transport-Security'], tags: ['passive', 'header'],
    })
    const preloadGaps = [maxAge < 31536000 ? 'max-age 至少 31536000（1 年）' : '', includeSubDomains ? '' : 'includeSubDomains', preload ? '' : 'preload'].filter(Boolean)
    if (preloadGaps.length) out.push({
      rule: 'headers.hsts.not_preload_ready', category: 'headers', severity: 'info',
      title: 'HSTS 尚未符合 preload 清單條件', detail: `要加入瀏覽器的 HSTS preload 清單還需要：${preloadGaps.join('、')}。`,
      recommendation: '想讓首次造訪也受 HSTS 保護時，滿足上述條件後到 hstspreload.org 提交；不打算加入可忽略。',
      location: { url }, evidence: { maxAge, includeSubDomains, preload }, cwe: ['CWE-319'], refs: ['https://hstspreload.org/'], tags: ['passive', 'header'],
    })
  }
  // CSP 品質（參考 Google CSP Evaluator）：nonce／hash、strict-dynamic 的瀏覽器行為都納入，避免誤報
  for (const issue of evaluateCsp(lower['content-security-policy'], lower['content-security-policy-report-only'])) out.push({
    ...issue, category: 'headers', location: { url },
    refs: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP', 'https://csp-evaluator.withgoogle.com/'], tags: ['passive', 'header', 'csp'],
  })
  return out
}

function cookieFindings(setCookie: string | undefined, isHttps: boolean, url: string): FindingInput[] {
  if (!setCookie) return []
  const out: FindingInput[] = []
  const cookies = setCookie.split(/\n|,(?=\s*[^;,=]+\s*=)/).slice(0, 10)
  for (const raw of cookies) {
    const name = raw.split('=', 1)[0]?.trim() || ''
    if (!/^(session|sessionid|sid|auth|token|jwt|access|connect\.sid|\.aspnetcore)/i.test(name)) continue
    const lower = raw.toLowerCase()
    const missing: string[] = []
    if (isHttps && !/;\s*secure\b/.test(lower)) missing.push('Secure')
    if (!/;\s*httponly\b/.test(lower)) missing.push('HttpOnly')
    if (!/;\s*samesite\b/.test(lower)) missing.push('SameSite')
    const sameSiteNoneWithoutSecure = /;\s*samesite\s*=\s*none\b/.test(lower) && !/;\s*secure\b/.test(lower)
    if (!missing.length && !sameSiteNoneWithoutSecure) continue
    if (sameSiteNoneWithoutSecure) out.push({
      rule: 'cookies.samesite_none_without_secure', category: 'cookies', severity: 'high',
      title: `工作階段 cookie ${name} 使用 SameSite=None 但沒有 Secure`,
      detail: 'SameSite=None 且缺少 Secure 時，瀏覽器可能拒絕該 cookie，或讓它在跨站情境下被送出。',
      recommendation: '加上 Secure；若不需要跨站傳送，改用 SameSite=Lax。',
      location: { url, param: name }, evidence: { cookie: name, sameSite: 'None' },
      cwe: ['CWE-614'], refs: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie#samesitesamesite-value'], tags: ['passive', 'cookie'],
    })
    if (!missing.length) continue
    out.push({
      rule: 'cookies.attributes', category: 'cookies', severity: missing.includes('Secure') && isHttps ? 'high' : 'medium',
      title: `工作階段 cookie ${name} 缺少安全屬性`,
      detail: `缺少 ${missing.join('、')}。`,
      recommendation: '為工作階段 cookie 加上 Secure、HttpOnly 與 SameSite=Lax（或更嚴格的設定）。',
      location: { url, param: name }, evidence: { cookie: name, missing: missing.join(',') },
      cwe: ['CWE-614', 'CWE-1004'], refs: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Cookies'], tags: ['passive', 'cookie'],
    })
  }
  return out
}

function tlsFindings(page: AuditFetchResult, target: URL, url: string, expiryDays?: number[]): FindingInput[] {
  const tls = page.tlsInfo
  if (target.protocol !== 'https:' || !tls) return []
  const out: FindingInput[] = []
  const host = normalizedHost(target)
  const expired = !tls.valid || tls.daysRemaining < 0
  // I6：分級由 tls-expiry-settings 的門檻推導（預設 7／14／21：≤7 critical、≤14 high、≤21 medium），與到期通知、憑證總覽同一組數字
  const severity: SecurityScanSeverity = expired ? 'critical' : certificateExpirySeverity(tls.daysRemaining, expiryDays) ?? 'info'
  if (expired || severity !== 'info') out.push({
    rule: expired ? 'tls.cert.expired' : 'tls.cert.expiring', category: 'tls', severity,
    title: expired ? 'TLS 憑證無效或已過期' : 'TLS 憑證即將過期',
    detail: `${tls.issuer || 'unknown issuer'} · 剩餘 ${tls.daysRemaining} 天。`,
    recommendation: '更新憑證並確認自動續約機制正常運作。',
    location: { url, host }, evidence: { issuer: tls.issuer, daysRemaining: tls.daysRemaining, valid: tls.valid },
    cwe: ['CWE-295'], refs: ['https://developer.mozilla.org/en-US/docs/Web/Security/Certificates'], tags: ['passive', 'tls'],
  })
  if (!hostMatches(tls.subjectAltName || [], host)) out.push({
    rule: 'tls.cert.hostname', category: 'tls', severity: 'high',
    title: 'TLS 憑證 hostname 不符', detail: `憑證 SAN 不含 ${host}。`,
    recommendation: '重新簽發包含該 host 的憑證。',
    location: { url, host }, evidence: { host, san: (tls.subjectAltName || []).slice(0, 10).join(',') },
    cwe: ['CWE-297'], refs: ['https://developer.mozilla.org/en-US/docs/Web/Security/Certificates'], tags: ['passive', 'tls'],
  })
  return out
}

function isoDate(value: unknown): string | null {
  const parsed = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null
  return parsed && Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null
}

/** I6：只取憑證的公開欄位（與 HTTP 監控寫入 monitors.tls_info 的形狀相同）；沒有到期日就不回。 */
function certificateInfo(tls: AuditFetchResult['tlsInfo']): SecurityCertificateInfo | undefined {
  const validTo = tls ? isoDate(tls.validTo) : null
  if (!tls || !validTo) return undefined
  return {
    valid: tls.valid === true, issuer: clip(tls.issuer, 256), subject: clip(tls.subject, 256),
    validFrom: isoDate(tls.validFrom), validTo, daysRemaining: Number(tls.daysRemaining),
    fingerprint: clip(tls.fingerprint, 128), serialNumber: clip(tls.serialNumber, 128),
    subjectAltName: (tls.subjectAltName || []).filter((name): name is string => typeof name === 'string').slice(0, 64).map(name => name.slice(0, 255)),
  }
}

function redirectFindings(page: AuditFetchResult, target: URL, url: string): FindingInput[] {
  const out: FindingInput[] = []
  const final = (() => { try { return new URL(page.finalUrl) } catch { return target } })()
  if (target.protocol === 'https:' && final.protocol !== 'https:') out.push({
    rule: 'redirect.downgrade', category: 'redirect', severity: 'high',
    title: 'HTTPS 重新導向至 HTTP', detail: `${target.href} → ${page.finalUrl}`,
    recommendation: '修正重新導向規則並啟用 HSTS，避免降級攻擊。',
    location: { url }, evidence: { finalUrl: page.finalUrl }, cwe: ['CWE-319'],
    refs: ['https://owasp.org/www-community/attacks/HTTP_Downgrade'], tags: ['passive', 'redirect'],
  })
  const chain = page.redirectChain || []
  if (chain.length > 2) out.push({
    rule: 'redirect.chain', category: 'redirect', severity: 'info',
    title: '重新導向鏈過長', detail: `${chain.length} 跳 → ${page.finalUrl}`,
    recommendation: '縮短重新導向鏈，降低延遲與維護成本。',
    location: { url }, evidence: { hops: chain.length }, cwe: [],
    refs: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Redirections'], tags: ['passive', 'redirect'],
  })
  return out
}

/** I4：目標是 https 時，另探一次同 host 的 http://（不跟轉址）；連不上只記 warning，不產生 finding。 */
async function httpUpgradeFindings(
  target: URL, deps: SecurityScanDeps, lookupFn: typeof lookup, warnings: string[],
): Promise<FindingInput[]> {
  const probeUrl = httpUpgradeProbeUrl(target)
  const prober = deps.httpUpgradeProber ?? (deps.fetcher ? undefined : defaultHttpUpgradeProber)
  if (!probeUrl || !prober) return []
  let probe: Awaited<ReturnType<HttpUpgradeProber>>
  try {
    await assertPublicDestination(probeUrl, lookupFn)
    probe = await prober(probeUrl.href)
  } catch (error) {
    warnings.push(`HTTP_UPGRADE_PROBE_FAILED: ${error instanceof HttpCheckError ? error.code : 'ERROR'}`)
    return []
  }
  const verdict = evaluateHttpUpgrade(probe, probeUrl)
  if (verdict.inconclusive) { warnings.push(`HTTP_UPGRADE_PROBE_FAILED: HTTP ${probe.status}`); return [] }
  if (verdict.upgraded) return []
  const evidence = { httpUrl: probeUrl.href, status: probe.status, location: clip(probe.location, 300) }
  const out: FindingInput[] = [{
    rule: 'redirect.http_not_upgraded', category: 'redirect', severity: 'low',
    title: 'HTTP 沒有轉址到 HTTPS',
    detail: `${probeUrl.href} 回 HTTP ${probe.status}${probe.location ? `（Location: ${clip(probe.location, 200)}）` : ''}，沒有以 301／302／307／308 導向同一站的 https。`,
    recommendation: '讓 80 埠永久（301／308）轉址到對應的 https:// 網址，並在 HTTPS 回應加上 HSTS。',
    location: { url: probeUrl.href }, evidence, cwe: ['CWE-319'],
    refs: ['https://developer.mozilla.org/en-US/docs/Web/Security/Transport_Layer_Security#http_to_https_redirects', 'https://owasp.org/www-community/vulnerabilities/Insecure_Transport'], tags: ['passive', 'redirect'],
  }]
  if (verdict.servedInClear) out.push({
    rule: 'redirect.http_served_in_clear', category: 'redirect', severity: 'medium',
    title: 'HTTP 版本直接以明文提供內容',
    detail: `${probeUrl.href} 回 HTTP ${probe.status}，內容與 cookie 可在未加密的連線上被竊聽或竄改。`,
    recommendation: '關閉 80 埠的內容服務，改為轉址到 https://，並啟用 HSTS。',
    location: { url: probeUrl.href }, evidence, cwe: ['CWE-319'],
    refs: ['https://owasp.org/www-community/vulnerabilities/Insecure_Transport'], tags: ['passive', 'redirect'],
  })
  return out
}

/** active_light：只對少數眾所周知的路徑送出 HEAD，不看內容、不注入、不跟大量重新導向。 */
const EXPOSURE_PATHS = [
  { path: '/.env', label: '環境變數檔', cwe: 'CWE-538' },
  { path: '/.git/config', label: 'Git 設定檔', cwe: 'CWE-538' },
  { path: '/.DS_Store', label: 'macOS 目錄索引', cwe: 'CWE-548' },
  { path: '/server-status', label: 'Apache server-status', cwe: 'CWE-200' },
  { path: '/actuator/env', label: 'Spring Boot actuator/env', cwe: 'CWE-200' },
  { path: '/phpinfo.php', label: 'phpinfo', cwe: 'CWE-200' },
] as const

async function exposureFindings(
  target: URL, fetcher: AuditFetcher, url: string, maxProbes: number,
): Promise<{ findings: FindingInput[]; probesUsed: number; warnings: string[] }> {
  const enabled = EXPOSURE_PATHS.slice(0, Math.max(0, Math.min(MAX_PROBES, maxProbes)))
  const findings: FindingInput[] = []
  const warnings: string[] = []
  let probesUsed = 0
  for (const probe of enabled) {
    probesUsed++
    try {
      let probeUrl: URL
      try { probeUrl = new URL(probe.path, target) } catch { continue }
      const response = await fetcher(probeUrl.href, 'HEAD')
      const contentType = String(response.headers['content-type'] || '').toLowerCase()
      const exposed = response.status >= 200 && response.status < 300 && !/text\/html/.test(contentType)
      if (!exposed) continue
      findings.push({
        rule: `exposure.${probe.path.replace(/[^a-z0-9]+/gi, '_')}`, category: 'exposure', severity: 'high',
        title: `可能暴露${probe.label}`, detail: `${probeUrl.href} 回 HTTP ${response.status}（${contentType || 'unknown content-type'}）。`,
        recommendation: `在網頁伺服器阻擋 ${probe.path} 的公開存取，並檢查是否曾經外洩敏感內容。`,
        location: { url: probeUrl.href }, evidence: { status: response.status, contentType },
        cwe: [probe.cwe], refs: ['https://owasp.org/www-project-web-security-testing-guide/'], tags: ['active_light', 'exposure'],
      })
    } catch (error) {
      warnings.push(`PROBE_FAILED ${probe.path}: ${error instanceof HttpCheckError ? error.code : 'ERROR'}`)
    }
  }
  return { findings, probesUsed, warnings }
}

/** 對外公開是為了回歸測試：調度端沒注入 fetcher 時必須用真正的 site-audit fetcher。 */
export function resolveAuditFetcher(deps: SecurityScanDeps, auth?: SecurityScanInput['auth'], origin?: string): AuditFetcher {
  if (!auth || !origin) return deps.fetcher || defaultAuditFetcher
  const headersFor = sameOriginHeaders(origin, { [auth.header]: auth.value })
  // 測試注入的 fetcher 拿到第三個參數；正式的 fetcher 每一跳都重新判斷 origin（轉址到別站不帶憑證）
  return deps.fetcher ? ((url, method) => (deps.fetcher as any)(url, method, headersFor(new URL(url)))) : createAuditFetcher({ headersFor })
}

/** S8：只有同 origin 的請求才附加登入標頭。 */
export function sameOriginHeaders(origin: string, headers: Record<string, string>): (url: URL) => Record<string, string> {
  return url => url.origin === origin ? headers : {}
}

export function scoreFindings(findings: SecurityFinding[]): { score: number; grade: SecurityScanReport['grade']; riskLevel: SecurityScanReport['riskLevel'] } {
  const penalty = findings.reduce((sum, finding) => sum + (PENALTY[finding.severity] || 0), 0)
  const score = Math.max(0, Math.min(100, 100 - penalty))
  const grade: SecurityScanReport['grade'] = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F'
  let riskLevel: SecurityScanReport['riskLevel'] = 'none'
  for (const severity of SECURITY_SCAN_SEVERITIES) if (findings.some(f => f.severity === severity)) riskLevel = severity
  return { score, grade, riskLevel }
}

export function compareVersion(left: string, right: string): number {
  const parse = (value: string) => value.split('.').map(part => Number(part) || 0)
  const a = parse(left), b = parse(right)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] || 0) - (b[i] || 0)
    if (diff) return diff > 0 ? 1 : -1
  }
  return 0
}

const WORD_CHAR = /[a-z0-9]/
/**
 * 簽章以「獨立的字」出現的位置（前後不能緊貼英數字）；`lowered` 與 `needle` 都要先轉小寫。
 * 套件型來源（GitHub Advisory／OSV）的簽章就是套件名，`tar`、`ms`、`ws` 這種短名用子字串比對會命中
 * `start`、`items`、`news`——2026-12-11 esim.226network.com 因此出現 31 筆 node-tar 誤報、分數 0。
 */
export function signatureTokenPositions(lowered: string, needle: string, limit = 50): number[] {
  const out: number[] = []
  if (!needle) return out
  const openStart = !WORD_CHAR.test(needle[0]!), openEnd = !WORD_CHAR.test(needle[needle.length - 1]!)
  for (let at = lowered.indexOf(needle); at >= 0 && out.length < limit; at = lowered.indexOf(needle, at + 1)) {
    const before = lowered[at - 1] ?? '', after = lowered[at + needle.length] ?? ''
    if ((openStart || !WORD_CHAR.test(before)) && (openEnd || !WORD_CHAR.test(after))) out.push(at)
  }
  return out
}

/** 安全比對：大小寫不敏感、以獨立字出現的字串＋固定版本上限；不執行規則提供的正則。掃描與規則試算共用，避免規則漂移。 */
export function matchRuleSignature(
  rule: { signature: string; maxVersion?: string | null; active?: boolean },
  text: string,
): { matched: boolean; version?: string; reason: string } {
  if (rule.active === false) return { matched: false, reason: 'Rule is disabled' }
  if (!rule.signature) return { matched: false, reason: 'Signature is empty' }
  const needle = rule.signature.toLowerCase()
  const positions = signatureTokenPositions(text.toLowerCase(), needle)
  if (!positions.length) return { matched: false, reason: 'Signature not found in sample' }
  if (!rule.maxVersion) return { matched: true, reason: 'Signature matched' }
  // 版本要緊接在簽章後（jquery-3.4.1、nginx/1.18.0、jquery v3.4.1、jquery@3.4.1），不再往後 16 字內隨便抓一個數字
  let found: RegExpExecArray | null = null
  for (const at of positions) {
    found = /^[\s/@:=_-]{0,3}v?(\d+(?:\.\d+){1,3})(?!\.?\d)/i.exec(text.slice(at + needle.length, at + needle.length + 32))
    if (found) break
  }
  if (!found) return { matched: false, reason: 'No version found after signature' }
  if (compareVersion(found[1]!, rule.maxVersion) > 0) {
    return { matched: false, version: found[1], reason: `Version ${found[1]} is above the upper bound ${rule.maxVersion}` }
  }
  return { matched: true, version: found[1], reason: 'Signature and version matched' }
}

/**
 * 只做大小寫不敏感的字串比對＋舊版本比對；不執行規則提供的正則。
 * P7-S3：不再只看前 100 筆；來源字串只轉一次小寫；CISA KEV 收錄的 CVE（含其他來源規則引用同一 CVE）
 * 標示 known-exploited，嚴重度至少 high。
 */
export function ruleFindings(page: AuditFetchResult, rules: SecurityRule[], url: string): FindingInput[] {
  const sources = [
    ...Object.entries(page.headers).map(([name, value]) => `${name}: ${value}`),
    page.body.slice(0, 200_000),
  ]
  const lowered = sources.map(source => source.toLowerCase())
  const kev = knownExploitedCves(rules)
  const out: FindingInput[] = []
  for (const rule of rules.slice(0, MAX_SCAN_RULES)) {
    if (rule.active === false || !rule.signature) continue
    const needle = rule.signature.toLowerCase()
    const index = lowered.findIndex(source => source.includes(needle) && signatureTokenPositions(source, needle, 1).length > 0)
    if (index < 0) continue
    const result = matchRuleSignature(rule, sources[index]!)
    if (!result.matched) continue
    const matchedVersion = result.version
    const exploited = isKnownExploited(rule, kev)
    out.push({
      rule: `vuln.${rule.key}`, category: 'vulnerabilities', severity: exploited ? kevSeverity(rule.severity) : rule.severity,
      title: rule.title,
      detail: `${rule.detail}（來源：${rule.source}${rule.sourceUrl ? ` · ${rule.sourceUrl}` : ''}）${exploited ? '　⚠ 此弱點已列入 CISA KEV（已知遭實際利用），請優先處理。' : ''}`,
      recommendation: rule.recommendation,
      location: { url },
      evidence: { signature: rule.signature, matchedVersion: matchedVersion || '', source: rule.source, sourceUrl: rule.sourceUrl, knownExploited: exploited, cves: cveIdsOf(rule).join(',') },
      cwe: rule.cwe || [], refs: [...(rule.sourceUrl ? [rule.sourceUrl] : []), ...(rule.refs || [])],
      tags: ['vulnerability-db', rule.source, ...(exploited ? ['known-exploited'] : [])],
    })
  }
  return out
}

/** P7-S1：非 HTTPS 頁面上有密碼欄位——帳密會以明文傳送（ZAP 10040／Mozilla Observatory 同類檢查）。 */
function passwordFormFindings(page: AuditFetchResult, url: string): FindingInput[] {
  if (page.finalUrl.startsWith('https:')) return []
  if (!/<input\b[^>]{0,500}type\s*=\s*["']?password\b/i.test(String(page.body || '').slice(0, 262144))) return []
  return [{
    rule: 'forms.password.insecure_transport', category: 'tls', severity: 'high',
    title: '密碼欄位出現在未加密（HTTP）的頁面',
    detail: '頁面不是透過 HTTPS 提供，表單中的密碼會以明文經過網路。',
    recommendation: '整站改用 HTTPS，並把 http:// 永久重新導向到 https://。',
    location: { url }, evidence: { pageUrl: url.slice(0, 300) }, cwe: ['CWE-319'],
    refs: ['https://owasp.org/www-community/vulnerabilities/Insecure_Transport'], tags: ['passive', 'forms'],
  }]
}

/** 爬到的其他頁：同一規則跨頁合併成一筆，evidence 帶受影響頁數與前 10 個網址。 */
function mergeCrawlFindings(base: FindingInput[], perPage: Array<{ url: string; findings: FindingInput[] }>): FindingInput[] {
  const byRule = new Map<string, { finding: FindingInput; pages: string[] }>()
  for (const finding of base) if (!byRule.has(finding.rule)) byRule.set(finding.rule, { finding, pages: [finding.location.url || ''] })
  const added: FindingInput[] = []
  for (const { url, findings } of perPage) {
    for (const finding of findings) {
      const existing = byRule.get(finding.rule)
      if (existing) {
        if (!existing.pages.includes(url)) existing.pages.push(url)
        if (SEVERITY_RANK[finding.severity] > SEVERITY_RANK[existing.finding.severity]) existing.finding.severity = finding.severity
        continue
      }
      const copy: FindingInput = { ...finding, evidence: { ...finding.evidence }, location: { ...finding.location, url } }
      byRule.set(finding.rule, { finding: copy, pages: [url] })
      added.push(copy)
    }
  }
  for (const { finding, pages } of byRule.values()) {
    if (pages.length < 2 && !added.includes(finding)) continue
    finding.evidence = { ...finding.evidence, affectedPages: pages.length, pageSamples: pages.slice(0, 10).join('\n').slice(0, 3000) }
  }
  return [...base, ...added]
}

export async function runSecurityScan(input: SecurityScanInput, deps: SecurityScanDeps = {}): Promise<SecurityScanReport> {
  let targetOrigin: string | undefined
  try { targetOrigin = new URL(input.url).origin } catch { /* 下面會丟 CONFIG_ERROR */ }
  const fetcher = resolveAuditFetcher(deps, input.auth, targetOrigin)
  const lookupFn = deps.lookupFn || lookup
  const resolveTxtFn = deps.resolveTxtFn || resolveTxt
  const started = Date.now()
  const enabled = (category: SecurityScanCategory): boolean => input.categories?.[category] !== false
  const warnings: string[] = []

  let target: URL
  try { target = new URL(input.url) } catch { throw new HttpCheckError('CONFIG_ERROR') }

  const requested: SecurityScanProfile = input.profile === 'active_light' ? 'active_light' : 'passive'
  let verified = false
  if (requested === 'active_light') {
    verified = deps.verifyOwnership ? await deps.verifyOwnership(input) : false
    if (!verified) warnings.push('OWNERSHIP_UNVERIFIED: active_light 已降級為 passive')
  }
  const profile: SecurityScanProfile = requested === 'active_light' && verified ? 'active_light' : 'passive'
  await assertPublicDestination(target, lookupFn)

  let page: AuditFetchResult
  try {
    page = await fetcher(target.href, 'GET')
  } catch (error) {
    // 連不上也算一份報告，讓使用者看到「沒有指紋」而不是拿到 500。
    page = {
      status: 0, headers: {}, body: '', elapsed: Date.now() - started,
      finalUrl: target.href, tlsInfo: null, redirectChain: [],
    }
    warnings.push(`FETCH_FAILED: ${error instanceof HttpCheckError ? error.code : 'ERROR'}`)
  }

  const findings: FindingInput[] = []
  const fp = fingerprintFrom(page, target.href)
  if (enabled('fingerprint')) findings.push(...fp.findings)
  if (enabled('headers')) findings.push(...headerFindings(page.headers, page.finalUrl.startsWith('https:'), target.href))
  if (enabled('cookies')) findings.push(...cookieFindings(page.headers['set-cookie'], page.finalUrl.startsWith('https:'), target.href))
  if (enabled('tls')) findings.push(...tlsFindings(page, target, target.href, deps.tlsExpiryDays))
  // P7-S1（單頁）：mixed content，只看已抓的 HTML
  if (enabled('tls')) {
    const csp = Object.entries(page.headers || {}).find(([key]) => key.toLowerCase() === 'content-security-policy')?.[1] ?? null
    findings.push(...mixedContentFindings(String(page.body || ''), page.finalUrl.startsWith('https:'), target.href, csp))
  }
  let tlsSummary: SecurityTlsSummary | undefined
  if (enabled('tls') && target.protocol === 'https:') {
    try {
      const port = target.port ? Number(target.port) : 443
      const probe = await (deps.tlsProber || defaultTlsProber)(normalizedHost(target), port, normalizedHost(target))
      // P7-S4：TLS 深度評分（協定、套件、前向保密、憑證鏈、金鑰長度、HSTS）
      const hsts = Object.entries(page.headers).find(([name]) => name.toLowerCase() === 'strict-transport-security')?.[1]
      const hstsMaxAge = hsts ? Number(/max-age\s*=\s*(\d+)/i.exec(String(hsts))?.[1] ?? 0) : null
      const tlsInfo = page.tlsInfo
      const graded = gradeTls(probe, {
        url: target.href, host: normalizedHost(target), hstsMaxAge,
        certExpired: !!tlsInfo && (!tlsInfo.valid || tlsInfo.daysRemaining < 0),
        hostnameMismatch: !!tlsInfo && !hostMatches(tlsInfo.subjectAltName || [], normalizedHost(target)),
      })
      tlsSummary = graded.summary
      findings.push(...graded.findings)
      if (probe.legacy) findings.push({
        rule: 'tls.protocol.legacy', category: 'tls', severity: 'high',
        title: '伺服器仍接受舊版 TLS（1.0／1.1）',
        detail: '以 TLS 1.0／1.1 握手成功；這些協定已被淘汰，可能受到降級攻擊。',
        recommendation: '在反向代理／伺服器設定最低 TLS 1.2（建議 1.3），關閉 TLS 1.0／1.1。',
        location: { url: target.href, host: normalizedHost(target) },
        evidence: { legacyAccepted: true }, cwe: ['CWE-327'],
        refs: ['https://datatracker.ietf.org/doc/html/rfc8996'], tags: ['passive', 'tls'],
      })
    } catch (error) {
      warnings.push(`TLS_PROBE_FAILED: ${error instanceof Error ? error.message.slice(0, 100) : 'ERROR'}`)
    }
  }
  if (enabled('tls')) findings.push(...passwordFormFindings(page, target.href))
  if (enabled('redirect')) findings.push(...redirectFindings(page, target, target.href))
  if (enabled('redirect') && page.status > 0) findings.push(...await httpUpgradeFindings(target, deps, lookupFn, warnings))
  if (enabled('vulnerabilities') && deps.rules?.length) findings.push(...ruleFindings(page, deps.rules, target.href))

  if (enabled('dns')) {
    try {
      const dns = await dnsFindings(normalizedHost(target), target.href, {
        lookupFn, resolveTxtFn, resolveMxFn: deps.resolveMxFn || resolveMx, ...(deps.resolveCaaFn ? { resolveCaaFn: deps.resolveCaaFn } : {}),
      })
      findings.push(...dns.findings)
      warnings.push(...dns.warnings)
    } catch (error) { warnings.push(`DNS_FAILED: ${error instanceof Error ? error.message.slice(0, 100) : 'ERROR'}`) }
  }

  let probesUsed = 0
  if (profile === 'active_light' && enabled('exposure')) {
    const probes = await exposureFindings(target, fetcher, target.href, input.maxProbes ?? 3)
    findings.push(...probes.findings)
    probesUsed = probes.probesUsed
    warnings.push(...probes.warnings)
    if (deps.templates?.length) {
      const result = await runTemplates(target, deps.templates, fetcher)
      findings.push(...result.findings)
      warnings.push(...result.warnings)
    }
  } else if (enabled('exposure') && profile === 'passive') {
    warnings.push('EXPOSURE_SKIPPED: 被動模式不送出探測請求（需驗證擁有權）')
  }

  // P7-S1：同網域被動爬蟲（選填；排程掃描預設不爬）。其他頁只跑與回應有關的被動規則。
  let crawlSummary: SecurityScanReport['crawl'] | undefined
  const extraPages: SurfacePage[] = []
  const maxPages = input.crawl ? Math.min(CRAWL_MAX_PAGES, Math.max(1, Math.floor(input.crawl.maxPages ?? CRAWL_DEFAULT_PAGES))) : 0
  if (maxPages > 1 && page.status > 0) {
    const crawl = await crawlSameSite({ url: target.href, depth: 0, page }, fetcher, url => assertPublicDestination(url, lookupFn), { maxPages, deadlineMs: deps.crawlDeadlineMs })
    const perPage = crawl.pages.slice(1).map(({ url, page: other }) => {
      const https = other.finalUrl.startsWith('https:')
      const csp = Object.entries(other.headers || {}).find(([key]) => key.toLowerCase() === 'content-security-policy')?.[1] ?? null
      const own: FindingInput[] = []
      if (enabled('headers')) own.push(...headerFindings(other.headers, https, url))
      if (enabled('cookies')) own.push(...cookieFindings(other.headers['set-cookie'], https, url))
      if (enabled('tls')) own.push(...mixedContentFindings(String(other.body || ''), https, url, csp), ...passwordFormFindings(other, url))
      if (enabled('vulnerabilities') && deps.rules?.length) own.push(...ruleFindings(other, deps.rules, url))
      return { url, findings: own }
    })
    for (const { url, page: other } of crawl.pages.slice(1)) extraPages.push({ url, html: String(other.body || '') })
    const merged = mergeCrawlFindings(findings.splice(0), perPage)
    findings.push(...merged)
    crawlSummary = {
      maxPages, pagesCrawled: crawl.pages.length, robotsFound: crawl.robotsFound, timedOut: crawl.timedOut, skipped: crawl.skipped,
      pages: crawl.pages.map(({ url, depth, page: crawled }) => ({ url, depth, status: crawled.status, findings: url === target.href ? null : perPage.find(item => item.url === url)?.findings.length ?? 0 })),
    }
    if (crawl.timedOut) warnings.push('CRAWL_TIMEOUT: 爬蟲達到時間上限，只檢查了部分頁面')
  }

  // S5：攻擊面摘要＋跨網域 script 缺 SRI（只用已抓到的頁面，不多送請求）
  let surface: SecurityScanReport['surface']
  if (page.status > 0) {
    const htmlPages: SurfacePage[] = [{ url: page.finalUrl, html: String(page.body || '') }, ...extraPages]
    const csp = Object.entries(page.headers || {}).find(([key]) => key.toLowerCase() === 'content-security-policy')?.[1] ?? null
    surface = buildAttackSurface(htmlPages, { csp, certificateNames: page.tlsInfo?.subjectAltName || [] })
    if (enabled('headers') && surface.scripts.withoutIntegrity.length) findings.push({
      rule: 'content.sri.missing', category: 'headers', severity: 'low',
      title: '跨網域指令碼沒有 Subresource Integrity',
      detail: `${surface.scripts.withoutIntegrity.length} 個從其他網域載入的 <script> 沒有 integrity 屬性；第三方 CDN 被入侵時，竄改過的程式會直接在你的頁面執行。`,
      recommendation: '對固定版本的第三方指令碼加上 integrity（SHA-384）與 crossorigin="anonymous"；會變動的（例如分析工具）改用 CSP 限制來源。',
      location: { url: target.href },
      evidence: { scripts: surface.scripts.withoutIntegrity.length, samples: surface.scripts.withoutIntegrity.slice(0, 10).join('\n') },
      cwe: ['CWE-353'], refs: ['https://developer.mozilla.org/en-US/docs/Web/Security/Subresource_Integrity', 'https://www.zaproxy.org/docs/alerts/90003/'], tags: ['passive', 'supply-chain'],
    })
  }

  // 去重＋排序；同一規則同一位置只留最严重的一筆。
  const byKey = new Map<string, SecurityFinding>()
  for (const finding of findings) {
    const key = `${finding.rule}|${finding.location.url || finding.location.host || ''}|${finding.location.param || ''}`
    const existing = byKey.get(key)
    if (existing && SEVERITY_RANK[existing.severity] >= SEVERITY_RANK[finding.severity]) continue
    byKey.set(key, { ...finding, key })
  }
  const sorted = [...byKey.values()]
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || Number(b.tags.includes('known-exploited')) - Number(a.tags.includes('known-exploited')) || a.key.localeCompare(b.key))
    .slice(0, MAX_FINDINGS)
  const { score, grade, riskLevel } = scoreFindings(sorted)
  const certificate = target.protocol === 'https:' ? certificateInfo(page.tlsInfo) : undefined

  return {
    url: input.url, finalUrl: page.finalUrl, host: normalizedHost(target), profile,
    checkedAt: (deps.now || new Date()).toISOString(), durationMs: Date.now() - started,
    score, grade, riskLevel, findings: sorted, fingerprint: fp.fingerprint, ...(tlsSummary ? { tls: tlsSummary } : {}), ...(certificate ? { certificate } : {}), ...(crawlSummary ? { crawl: crawlSummary } : {}), ...(surface ? { surface } : {}), ...(input.auth ? { authenticated: true } : {}), warnings,
    limits: { maxProbes: MAX_PROBES, probesUsed, maxFindings: MAX_FINDINGS },
  }
}
