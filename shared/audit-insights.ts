/**
 * 網站健檢「分類分數＋問題清單」（參考 Lighthouse 的四大分類、Semrush／Ahrefs Site Audit 的
 * Errors／Warnings／Notices 與「How to fix」、GTmetrix 的 TTFB／頁面大小、SEOptimer 的 on-page 建議）。
 *
 * 只用健檢已經抓到的那一頁（狀態、標頭、HTML、時間分段、重新導向鏈），不多送任何請求。
 * 與既有的總分（scoreChecks）分開：總分維持原算法，已設 minScore 的監控不會因新規則而改變判定。
 */
export type InsightCategory = 'performance' | 'seo' | 'security' | 'bestPractices'
export type InsightSeverity = 'error' | 'warning' | 'notice'

export const INSIGHT_CATEGORIES: readonly InsightCategory[] = ['performance', 'seo', 'security', 'bestPractices']

export interface InsightIssue {
  id: string
  category: InsightCategory
  severity: InsightSeverity
  /** 英文 i18n key（畫面用 $t 翻譯）。 */
  title: string
  /** 具體數值，例如 "1,240 ms"、"3 images"；不翻譯。 */
  value?: string
  /** 怎麼修（英文 i18n key）。 */
  fix: string
}

export interface CategoryScore { score: number; errors: number; warnings: number; notices: number }

export interface AuditInsights {
  categories: Record<InsightCategory, CategoryScore>
  issues: InsightIssue[]
}

export interface InsightInput {
  finalUrl: string
  status: number
  headers: Record<string, string>
  html: string | null
  /** 下載後（解壓縮後）的 HTML 位元組數。 */
  bytes: number
  ttfbMs: number | null
  redirects: number
  seo: {
    titleLength: number | null
    descriptionLength: number | null
    canonical: string | null
    openGraph: { title: boolean; description: boolean; image: boolean }
    jsonLdTypes: string[]
    h1Count: number
    imagesMissingAlt: number
    imageCount: number
    robots: { noindex: boolean }
    lang?: string | null
    viewport?: boolean
    favicon?: boolean
  } | null
}

const PENALTY: Record<InsightSeverity, number> = { error: 25, warning: 10, notice: 3 }

const kb = (bytes: number) => `${Math.round(bytes / 1024)} KB`

/** 標頭名稱不分大小寫。 */
function headerMap(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]))
}

/** head 區段（第一個 </head> 之前，最多 256 KB）。 */
function headOf(html: string): string {
  const slice = html.slice(0, 262144)
  const end = slice.search(/<\/head>/i)
  return end >= 0 ? slice.slice(0, end) : slice
}

/** head 裡沒有 async／defer／module 的外部 script（Lighthouse「render-blocking resources」的簡化版）。 */
export function renderBlockingScripts(html: string): number {
  const tags = headOf(html).match(/<script\b[^>]{0,1000}>/gi) || []
  return tags.filter(tag => /\bsrc\s*=/i.test(tag) && !/\b(async|defer)\b/i.test(tag) && !/type\s*=\s*["']module["']/i.test(tag)).length
}

export function buildAuditInsights(input: InsightInput): AuditInsights {
  const issues: InsightIssue[] = []
  const add = (issue: InsightIssue) => issues.push(issue)
  const headers = headerMap(input.headers)
  const html = input.html
  let isHttps = false
  try { isHttps = new URL(input.finalUrl).protocol === 'https:' } catch { /* 無效網址當作非 HTTPS */ }
  const contentType = headers['content-type'] || ''

  // ── 效能 ────────────────────────────────────────────────
  if (input.ttfbMs !== null) {
    if (input.ttfbMs > 1800) add({ id: 'slow-ttfb', category: 'performance', severity: 'error', title: 'Server response is very slow', value: `${input.ttfbMs} ms`, fix: 'Aim for a time to first byte under 600 ms: cache rendered pages, add a CDN, and profile slow database queries or upstream calls.' })
    else if (input.ttfbMs > 600) add({ id: 'slow-ttfb', category: 'performance', severity: 'warning', title: 'Server response is slow', value: `${input.ttfbMs} ms`, fix: 'Aim for a time to first byte under 600 ms: cache rendered pages, add a CDN, and profile slow database queries or upstream calls.' })
  }
  if (html !== null) {
    if (input.bytes > 500 * 1024) add({ id: 'large-html', category: 'performance', severity: 'warning', title: 'HTML document is very large', value: kb(input.bytes), fix: 'Keep the HTML under about 100 KB: remove inlined data and large inline scripts or styles, and paginate long lists.' })
    else if (input.bytes > 100 * 1024) add({ id: 'large-html', category: 'performance', severity: 'notice', title: 'HTML document is large', value: kb(input.bytes), fix: 'Keep the HTML under about 100 KB: remove inlined data and large inline scripts or styles, and paginate long lists.' })
    const encoding = (headers['content-encoding'] || '').toLowerCase()
    if (input.bytes > 1024 && !/gzip|br|zstd|deflate/.test(encoding)) add({ id: 'no-compression', category: 'performance', severity: 'warning', title: 'Text compression is not enabled', value: kb(input.bytes), fix: 'Enable gzip or Brotli for HTML, CSS and JavaScript on the web server or CDN.' })
    const blocking = renderBlockingScripts(html)
    if (blocking > 3) add({ id: 'render-blocking', category: 'performance', severity: 'warning', title: 'Scripts block the first render', value: String(blocking), fix: 'Add defer or async to scripts in <head>, or move them to the end of <body>.' })
    else if (blocking > 0) add({ id: 'render-blocking', category: 'performance', severity: 'notice', title: 'Scripts block the first render', value: String(blocking), fix: 'Add defer or async to scripts in <head>, or move them to the end of <body>.' })
  }
  if (input.redirects >= 2) add({ id: 'redirect-chain', category: 'performance', severity: 'warning', title: 'Multiple redirects before the page', value: String(input.redirects), fix: 'Link straight to the final URL; each redirect adds a full round trip.' })
  else if (input.redirects === 1) add({ id: 'redirect-chain', category: 'performance', severity: 'notice', title: 'The page is reached through a redirect', value: '1', fix: 'Link straight to the final URL; each redirect adds a full round trip.' })
  if (html !== null && !headers['cache-control'] && !headers['etag'] && !headers['last-modified']) add({ id: 'no-cache-validators', category: 'performance', severity: 'notice', title: 'No caching headers on the page', fix: 'Send Cache-Control plus an ETag or Last-Modified so browsers and CDNs can revalidate instead of downloading again.' })

  // ── SEO ────────────────────────────────────────────────
  const seo = input.seo
  if (seo) {
    if (seo.robots.noindex) add({ id: 'noindex', category: 'seo', severity: 'error', title: 'The page asks search engines not to index it', fix: 'Remove noindex from the robots meta tag if this page should appear in search results.' })
    if (seo.titleLength === null || seo.titleLength === 0) add({ id: 'title-missing', category: 'seo', severity: 'error', title: 'The page has no title', fix: 'Add a unique <title> of about 30–60 characters that describes the page.' })
    else if (seo.titleLength < 10 || seo.titleLength > 60) add({ id: 'title-length', category: 'seo', severity: 'warning', title: seo.titleLength < 10 ? 'The title is too short' : 'The title is too long', value: `${seo.titleLength}`, fix: 'Keep the title between about 30 and 60 characters so it is not cut off in search results.' })
    if (seo.descriptionLength === null || seo.descriptionLength === 0) add({ id: 'description-missing', category: 'seo', severity: 'warning', title: 'The page has no meta description', fix: 'Add a meta description of about 70–160 characters; search engines often show it under the title.' })
    else if (seo.descriptionLength < 50 || seo.descriptionLength > 160) add({ id: 'description-length', category: 'seo', severity: 'notice', title: seo.descriptionLength < 50 ? 'The meta description is short' : 'The meta description is long', value: `${seo.descriptionLength}`, fix: 'Keep the meta description between about 70 and 160 characters.' })
    if (seo.h1Count === 0) add({ id: 'h1-missing', category: 'seo', severity: 'warning', title: 'The page has no H1 heading', fix: 'Add one <h1> that states the main topic of the page.' })
    else if (seo.h1Count > 1) add({ id: 'h1-multiple', category: 'seo', severity: 'notice', title: 'The page has more than one H1', value: String(seo.h1Count), fix: 'Use one <h1> for the main topic and <h2>–<h6> for sections.' })
    if (!seo.canonical) add({ id: 'canonical-missing', category: 'seo', severity: 'notice', title: 'No canonical URL', fix: 'Add <link rel="canonical"> pointing to the preferred URL to avoid duplicate-content splits.' })
    else {
      try {
        const canonical = new URL(seo.canonical, input.finalUrl), final = new URL(input.finalUrl)
        if (canonical.host !== final.host) add({ id: 'canonical-other-host', category: 'seo', severity: 'warning', title: 'The canonical URL points to another host', value: canonical.host, fix: 'Make sure the canonical URL is intentional; a wrong host tells search engines to index another site instead.' })
      } catch { add({ id: 'canonical-invalid', category: 'seo', severity: 'warning', title: 'The canonical URL is not valid', fix: 'Use an absolute https:// URL in <link rel="canonical">.' }) }
    }
    if (seo.imagesMissingAlt > 0) add({ id: 'img-alt', category: 'seo', severity: seo.imagesMissingAlt > 5 ? 'warning' : 'notice', title: 'Images without alt text', value: `${seo.imagesMissingAlt} / ${seo.imageCount}`, fix: 'Describe meaningful images in alt; use alt="" for decorative ones.' })
    if (seo.viewport === false) add({ id: 'viewport-missing', category: 'seo', severity: 'error', title: 'No mobile viewport', fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> so the page is mobile-friendly.' })
    if (!seo.lang) add({ id: 'lang-missing', category: 'seo', severity: 'notice', title: 'The page language is not declared', fix: 'Set <html lang="…">, for example lang="zh-Hant-TW" or lang="en".' })
    if (!(seo.openGraph.title && seo.openGraph.description && seo.openGraph.image)) add({ id: 'open-graph', category: 'seo', severity: 'notice', title: 'Social sharing tags are incomplete', value: [seo.openGraph.title ? '' : 'og:title', seo.openGraph.description ? '' : 'og:description', seo.openGraph.image ? '' : 'og:image'].filter(Boolean).join(', '), fix: 'Add og:title, og:description and og:image so links look right when shared.' })
    if (!seo.jsonLdTypes.length) add({ id: 'structured-data', category: 'seo', severity: 'notice', title: 'No structured data', fix: 'Add schema.org JSON-LD (for example Organization, WebSite or Product) to qualify for rich results.' })
  }

  // ── 安全 ────────────────────────────────────────────────
  if (!isHttps) add({ id: 'not-https', category: 'security', severity: 'error', title: 'The page is not served over HTTPS', fix: 'Serve the site over HTTPS and redirect http:// to https://.' })
  else if (!headers['strict-transport-security']) add({ id: 'hsts', category: 'security', severity: 'warning', title: 'HSTS is not enabled', fix: 'Send Strict-Transport-Security: max-age=31536000; includeSubDomains once every subdomain supports HTTPS.' })
  if (html !== null && !headers['content-security-policy']) add({ id: 'csp', category: 'security', severity: 'warning', title: 'No Content Security Policy', fix: 'Start with Content-Security-Policy-Report-Only to find what the page loads, then enforce a policy.' })
  if (!headers['x-content-type-options']) add({ id: 'nosniff', category: 'security', severity: 'notice', title: 'MIME sniffing is not disabled', fix: 'Send X-Content-Type-Options: nosniff.' })
  if (html !== null && !headers['x-frame-options'] && !/frame-ancestors/i.test(headers['content-security-policy'] || '')) add({ id: 'clickjacking', category: 'security', severity: 'notice', title: 'The page can be framed by other sites', fix: "Send X-Frame-Options: DENY or a CSP frame-ancestors 'self' directive." })
  const disclosed = [headers['server'], headers['x-powered-by'], headers['x-aspnet-version']].filter((value): value is string => !!value && /\d/.test(value))
  if (disclosed.length) add({ id: 'version-disclosure', category: 'security', severity: 'notice', title: 'The server reveals software versions', value: disclosed.join(', ').slice(0, 120), fix: 'Remove version numbers from Server and X-Powered-By headers.' })

  // ── 最佳實務 ────────────────────────────────────────────
  if (html !== null) {
    if (!/^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype html/i.test(html.slice(0, 4096))) add({ id: 'doctype', category: 'bestPractices', severity: 'notice', title: 'No HTML5 doctype', fix: 'Start the document with <!DOCTYPE html> so browsers use standards mode.' })
    if (!/charset=/i.test(contentType) && !/<meta[^>]{0,200}charset\s*=/i.test(headOf(html))) add({ id: 'charset', category: 'bestPractices', severity: 'warning', title: 'Character encoding is not declared', fix: 'Send Content-Type: text/html; charset=utf-8 or add <meta charset="utf-8"> at the top of <head>.' })
    if (seo && seo.favicon === false) add({ id: 'favicon', category: 'bestPractices', severity: 'notice', title: 'No favicon declared', fix: 'Add <link rel="icon" href="/favicon.ico"> (and an apple-touch-icon for iOS).' })
    if (isHttps && /<(?:script|img|iframe|link)\b[^>]{0,500}(?:src|href)\s*=\s*["']http:\/\//i.test(html.slice(0, 524288))) add({ id: 'mixed-content', category: 'bestPractices', severity: 'warning', title: 'The HTTPS page loads http:// resources', fix: 'Load every script, image, style and frame over https://; browsers block or warn on mixed content.' })
  }
  if (input.status >= 400) add({ id: 'error-status', category: 'bestPractices', severity: 'error', title: 'The page returns an error status', value: `HTTP ${input.status}`, fix: 'Fix the error or redirect the URL; error pages are dropped from search and hurt users.' })

  const categories = Object.fromEntries(INSIGHT_CATEGORIES.map(category => {
    const own = issues.filter(issue => issue.category === category)
    const count = (severity: InsightSeverity) => own.filter(issue => issue.severity === severity).length
    const penalty = own.reduce((sum, issue) => sum + PENALTY[issue.severity], 0)
    return [category, { score: Math.max(0, 100 - penalty), errors: count('error'), warnings: count('warning'), notices: count('notice') }]
  })) as Record<InsightCategory, CategoryScore>
  const order: Record<InsightSeverity, number> = { error: 0, warning: 1, notice: 2 }
  issues.sort((a, b) => order[a.severity] - order[b.severity] || INSIGHT_CATEGORIES.indexOf(a.category) - INSIGHT_CATEGORIES.indexOf(b.category))
  return { categories, issues }
}

/**
 * C5（精簡版 Page X-ray，參考 sitespeed.io／GTmetrix 的資源組成）：只從已抓的 HTML 數資源與第三方網域，
 * 不下載任何資源，所以沒有各資源大小。
 */
export interface PageComposition {
  htmlBytes: number
  scripts: number
  inlineScripts: number
  stylesheets: number
  images: number
  iframes: number
  fonts: number
  renderBlocking: number
  thirdPartyHosts: string[]
}

const COMPOSITION_SCAN = 524288

function siteOf(host: string): string {
  // 粗略的可註冊網域：取最後兩段（co.uk 這類二級公共字尾取三段）
  const parts = host.toLowerCase().replace(/\.$/, '').split('.')
  const two = parts.slice(-2).join('.')
  return /^(?:co|com|net|org|gov|edu|ac|or|ne|go)\.[a-z]{2}$/.test(two) && parts.length >= 3 ? parts.slice(-3).join('.') : two
}

export function pageComposition(html: string, finalUrl: string, bytes: number): PageComposition {
  const slice = html.slice(0, COMPOSITION_SCAN)
  let own = ''
  try { own = siteOf(new URL(finalUrl).hostname) } catch { /* 無效網址：全部視為第三方 */ }
  const hosts = new Set<string>()
  const noteHost = (value: string | undefined) => {
    if (!value) return
    try {
      const url = new URL(value.replace(/&amp;/g, '&'), finalUrl)
      if ((url.protocol === 'http:' || url.protocol === 'https:') && siteOf(url.hostname) !== own) hosts.add(url.hostname.toLowerCase())
    } catch { /* 略過無效網址 */ }
  }
  const attr = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)?.slice(1).find(v => v !== undefined)
  const scriptTags = slice.match(/<script\b[^>]{0,2000}>/gi) || []
  const scripts = scriptTags.filter(tag => /\bsrc\s*=/i.test(tag))
  scripts.forEach(tag => noteHost(attr(tag, 'src')))
  const links = slice.match(/<link\b[^>]{0,2000}>/gi) || []
  const stylesheets = links.filter(tag => /\brel\s*=\s*["']?[^"'>]*\bstylesheet\b/i.test(tag))
  stylesheets.forEach(tag => noteHost(attr(tag, 'href')))
  const fonts = links.filter(tag => /\bas\s*=\s*["']?font\b/i.test(tag) || /\.(?:woff2?|ttf|otf)(?:[?#]|["'\s>])/i.test(tag)).length
  const images = slice.match(/<img\b[^>]{0,2000}>/gi) || []
  images.forEach(tag => noteHost(attr(tag, 'src')))
  const iframes = slice.match(/<iframe\b[^>]{0,2000}>/gi) || []
  iframes.forEach(tag => noteHost(attr(tag, 'src')))
  return {
    htmlBytes: bytes, scripts: scripts.length, inlineScripts: scriptTags.length - scripts.length,
    stylesheets: stylesheets.length, images: images.length, iframes: iframes.length, fonts,
    renderBlocking: renderBlockingScripts(html), thirdPartyHosts: [...hosts].sort().slice(0, 50),
  }
}
