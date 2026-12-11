// shared/types/security-scan.ts — 網站弱點／滲透檢查（參考 ai-security-monitor webscan 的 finding 格式）

/** 被動檢查只發出與一般瀏覽器相近的請求；active_light 需先驗證擁有權。 */
export const SECURITY_SCAN_PROFILES = ['passive', 'active_light'] as const
export type SecurityScanProfile = (typeof SECURITY_SCAN_PROFILES)[number]

export const SECURITY_SCAN_SEVERITIES = ['info', 'low', 'medium', 'high', 'critical'] as const
export type SecurityScanSeverity = (typeof SECURITY_SCAN_SEVERITIES)[number]

export const SECURITY_SCAN_CATEGORIES = ['fingerprint', 'headers', 'cookies', 'tls', 'dns', 'redirect', 'exposure', 'vulnerabilities'] as const
export type SecurityScanCategory = (typeof SECURITY_SCAN_CATEGORIES)[number]

export interface SecurityFinding {
  /** 同一份報告內的去重鍵（rule + 位置 + 參數）。 */
  key: string
  /** 規則 id，例如 `headers.csp.missing`。 */
  rule: string
  category: SecurityScanCategory
  severity: SecurityScanSeverity
  title: string
  detail: string
  recommendation: string
  location: { url?: string; host?: string; param?: string }
  evidence: Record<string, string | number | boolean | null>
  cwe: string[]
  /** 外部參考（CVE / OWASP / MDN）；只放公開文件連結，不對第三方發出請求。 */
  refs: string[]
  tags: string[]
}

export interface SecurityScanFingerprint {
  status: number | null
  title: string | null
  server: string | null
  technologies: string[]
  finalUrl: string
  redirects: number
}

/** TLS 深度檢查摘要（P7-S4）；非 https 或未探測時不存在。 */
export interface SecurityTlsSummary {
  grade: 'A+' | 'A' | 'B' | 'C' | 'F'
  protocol: string | null
  cipher: string | null
  forwardSecrecy: boolean | null
  tls13: boolean | null
  legacyProtocols: boolean
  chainComplete: boolean | null
  trusted: boolean | null
  keyType: string | null
  keyBits: number | null
  hstsMaxAge: number | null
}

/** I6：伺服器憑證的公開資訊（https 目標才有）；排程掃描用它更新監控的憑證快取，讓 WSA 監控出現在憑證總覽。 */
export interface SecurityCertificateInfo {
  valid: boolean
  issuer: string
  subject: string
  validFrom: string | null
  validTo: string
  daysRemaining: number
  fingerprint: string
  serialNumber: string
  subjectAltName: string[]
}

/** S5：攻擊面摘要（只用已抓到的頁面與憑證，不多送請求）。 */
export type SurfaceUse = 'script' | 'style' | 'frame' | 'form' | 'link' | 'media' | 'csp'

export interface AttackSurface {
  pagesAnalyzed: number
  /** 同一網站（可註冊網域相同）的其他主機名稱。 */
  sameSiteHosts: string[]
  /** 憑證 SAN 裡、但頁面沒提到的名稱（常是被遺忘的子網域）。 */
  certificateOnlyNames: string[]
  thirdParty: Array<{ host: string; uses: SurfaceUse[] }>
  forms: Array<{ page: string; action: string; method: string; password: boolean; fileUpload: boolean; crossSite: boolean }>
  scripts: { external: number; crossOrigin: number; withoutIntegrity: string[] }
}

export interface SecurityScanReport {
  url: string
  finalUrl: string
  host: string
  profile: SecurityScanProfile
  checkedAt: string
  durationMs: number
  /** 0–100，100 代表沒有發現；依嚴重度扣分。 */
  score: number
  grade: 'A' | 'B' | 'C' | 'D' | 'F'
  riskLevel: SecurityScanSeverity | 'none'
  findings: SecurityFinding[]
  fingerprint: SecurityScanFingerprint
  /** 只在 https 目標完成 TLS 探測時存在。 */
  tls?: SecurityTlsSummary
  /** I6：https 目標拿到憑證時存在（舊報告沒有）。 */
  certificate?: SecurityCertificateInfo
  warnings: string[]
  /** probedAt（I5）：這份報告的敏感路徑探測結果的時間（排程每 24 小時最多探測一次，期間沿用上次結果）。 */
  limits: { maxProbes: number; probesUsed: number; maxFindings: number; probedAt?: string }
  /** P7-S1：同網域爬蟲摘要（只在要求爬蟲時存在）。findings 為 null 表示起始頁（其發現已在全部清單）。 */
  crawl?: {
    maxPages: number; pagesCrawled: number; robotsFound: boolean; timedOut: boolean
    skipped: { robots: number; error: number; nonHtml: number }
    pages: Array<{ url: string; depth: number; status: number; findings: number | null }>
  }
  /** S5：攻擊面摘要（舊報告沒有）。 */
  surface?: AttackSurface
  /** S8：這份報告是帶登入憑證掃的（不含憑證本身）。 */
  authenticated?: boolean
}

export interface SecurityScanInput {
  url: string
  profile?: SecurityScanProfile
  verify?: { method: 'dns-txt' | 'well-known'; token: string }
  /** 可關閉個別類別；預設全部開啟。 */
  categories?: Partial<Record<SecurityScanCategory, boolean>>
  /** 主動探測的路徑上限（0–6，伺服器端會夾制）。 */
  maxProbes?: number
  /** P7-S1：同網域被動爬蟲；maxPages 含起始頁（2–25，預設 10）。不給就只掃單頁。 */
  crawl?: { maxPages?: number }
  /** S8：登入後掃描（伺服器端從環境機密解出的值；只附加在同 origin 的請求，不會出現在報告裡）。 */
  auth?: { header: 'authorization' | 'cookie'; value: string }
}

/** 漏洞規則可由使用者維護；source/sourceUrl 顯示在規則清單與掃描報告，便於追溯。 */
export const SECURITY_RULE_SOURCES = ['NVD', 'OWASP', 'CISA KEV', 'GitHub Advisory', 'OSV', 'EUVD', 'CIRCL', 'Custom'] as const
export type SecurityRuleSource = typeof SECURITY_RULE_SOURCES[number]

export interface SecurityRule {
  key: string
  source: SecurityRuleSource
  sourceUrl: string
  product: string
  /** 出現在 header／HTML 的可見字串；只做大小寫不敏感的字串比對，不執行正則。 */
  signature: string
  /** 比對到的版本 <= 此值才通報；空值表示只做資訊提示。 */
  maxVersion?: string
  severity: SecurityScanSeverity
  title: string
  detail: string
  recommendation: string
  refs: string[]
  cwe: string[]
  active?: boolean
  id?: number
  updatedAt?: string
}
