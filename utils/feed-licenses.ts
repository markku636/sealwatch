// 漏洞資料庫來源的授權資訊（給 /settings/vulnerability-db 的個人／企業模式使用）。
// 只放「有官方依據」的標注；查不到官方條款的來源一律標 unverified，不臆測。
// 這裡是純資料與純函式，unit test 可直接載入，不碰 Nitro runtime / DB。

export type FeedCommercialUse = 'yes' | 'attribution' | 'share-alike' | 'unverified'

export interface FeedLicenseMeta {
  /** 授權名稱（顯示用，簡短）。 */
  license: string
  /** 商用可行性分類：yes=無額外義務、attribution=需署名、share-alike=需相同方式分享、unverified=官方條款未確認。 */
  commercial: FeedCommercialUse
  /** 一句話說明商用時要注意什麼。 */
  summary: string
  /** 官方授權／條款頁面。 */
  url: string
}

// 依據（2026-12-05 查核）：
// - GitHub Advisory：repo LICENSE.md = CC-BY-4.0（需署名、可商用）。
// - OWASP Top 10：repo LICENSE = CC BY-SA 4.0（需署名、相同方式分享、可商用）。
// - OSV.dev：平台程式 Apache-2.0；彙整的上游資料各自授權（CC-BY-4.0 / CC0 / MIT / BSD）。
// - NIST NVD：NIST SRD 編譯著作（15 U.S.C. §290(e)），使用時依 NIST 聲明標注。
// - CIRCL vulnerability-lookup：資料 CC-BY-4.0、軟體 AGPL-3.0。
// - CISA KEV：美國政府作品，官方 license.txt 目前抓不到內容，僅標註「CISA 條款」不宣稱 CC0。
// - EUVD（ENISA）：官方 legal notice 未能取得可辨識條款，標 unverified。
export const FEED_LICENSE_META: Record<string, FeedLicenseMeta> = {
  'CISA KEV': {
    license: 'U.S. Government work (CISA terms)',
    commercial: 'yes',
    summary: '美國政府公開資料；使用時依 CISA 網站條款標注來源。',
    url: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog',
  },
  OSV: {
    license: 'Apache-2.0 platform; upstream data varies',
    commercial: 'attribution',
    summary: '平台 Apache-2.0；彙整資料依各上游（CC-BY-4.0 / CC0 / MIT / BSD）標注。',
    url: 'https://google.github.io/osv.dev/data/',
  },
  'NVD API 2.0': {
    license: 'NIST SRD compilation',
    commercial: 'attribution',
    summary: 'NIST SRD 編譯著作；使用時保留 NIST 著作權聲明。',
    url: 'https://www.nist.gov/open/license',
  },
  'GitHub Advisory': {
    license: 'CC-BY-4.0',
    commercial: 'attribution',
    summary: '可商用，需保留 GitHub Advisory Database 署名。',
    url: 'https://github.com/github/advisory-database/blob/main/LICENSE.md',
  },
  'OWASP Top 10': {
    license: 'CC-BY-SA-4.0',
    commercial: 'share-alike',
    summary: '可商用，需署名並以相同方式分享衍生內容。',
    url: 'https://github.com/OWASP/Top10/blob/master/LICENSE',
  },
  EUVD: {
    license: 'ENISA terms (unverified)',
    commercial: 'unverified',
    summary: '官方條款頁未能確認可商用範圍；企業模式預設停用。',
    url: 'https://euvd.enisa.europa.eu/',
  },
  CIRCL: {
    license: 'CC-BY-4.0 (data); AGPL-3.0 (code)',
    commercial: 'attribution',
    summary: '資料可商用，需保留 CIRCL 署名。',
    url: 'https://vulnerability.circl.lu/',
  },
}

export const FEED_MODE_STORAGE_KEY = 'sealwatch:feed-mode'

export type FeedDeploymentMode = 'personal' | 'enterprise'

/** 企業模式是否預設允許此來源（授權已確認可商用）。 */
export function isEnterpriseAllowed(source: string): boolean {
  const meta = FEED_LICENSE_META[source]
  return !!meta && meta.commercial !== 'unverified'
}

/** 取得來源授權資訊；未知來源回 null，不偽造。 */
export function feedLicense(source: string): FeedLicenseMeta | null {
  return FEED_LICENSE_META[source] ?? null
}

/** 依模式篩出預設啟用的來源（保留輸入順序）。 */
export function defaultSourcesForMode(mode: FeedDeploymentMode, sources: string[]): string[] {
  if (mode === 'enterprise') return sources.filter(isEnterpriseAllowed)
  return [...sources]
}

/** 頁面上列出的七個來源（與 server/services/security-scan/feeds.ts 的 FEED_SOURCES 同順序；unit test 對齊）。 */
export const ALL_FEED_SOURCES = ['CISA KEV', 'OSV', 'NVD API 2.0', 'GitHub Advisory', 'OWASP Top 10', 'EUVD', 'CIRCL'] as const

/**
 * 第一次打開（還沒存過來源設定）時預設勾選的「常用必要」來源；與伺服器端 RECOMMENDED_FEED_SOURCES 相同。
 * KEV＝已知遭利用（必要）、NVD＝CVE 主資料、OWASP＝內建規則、EUVD＝歐盟 CVE 彙整（企業模式因授權未確認而排除）。
 */
export const RECOMMENDED_FEED_SOURCES = ['CISA KEV', 'NVD API 2.0', 'OWASP Top 10', 'EUVD'] as const

/** 簽章多是套件名（npm、PyPI…）的來源：對被動網站掃描幫助小、曾造成誤報，保留可選但不預設。 */
export const PACKAGE_FEED_SOURCES = ['OSV', 'GitHub Advisory', 'CIRCL'] as const

export function isRecommendedFeed(source: string): boolean {
  return (RECOMMENDED_FEED_SOURCES as readonly string[]).includes(source)
}

export function isPackageFeed(source: string): boolean {
  return (PACKAGE_FEED_SOURCES as readonly string[]).includes(source)
}

/** 依模式取得預設勾選：建議來源，再套用企業模式的授權篩選（保留順序）。 */
export function recommendedSourcesForMode(mode: FeedDeploymentMode): string[] {
  return defaultSourcesForMode(mode, [...RECOMMENDED_FEED_SOURCES])
}

/** 讀瀏覽器記住的個人／企業模式；不能用 storage 或沒存過就是個人模式。 */
export function storedFeedMode(): FeedDeploymentMode {
  try {
    return globalThis.localStorage?.getItem(FEED_MODE_STORAGE_KEY) === 'enterprise' ? 'enterprise' : 'personal'
  } catch {
    return 'personal'
  }
}

/** 授權分類轉成顯示用短標籤。 */
export function commercialBadge(use: FeedCommercialUse): string {
  switch (use) {
    case 'yes':
      return 'Commercial: allowed'
    case 'attribution':
      return 'Commercial: attribution'
    case 'share-alike':
      return 'Commercial: share-alike'
    default:
      return 'Commercial: needs review'
  }
}
