/**
 * 網站比較（P8-C1／C3／C7）的純邏輯：2–5 個網站並排，指定一個基準站，
 * 每一列標出最佳與落後者、以及和基準站不同的格子。
 * 參考 WebPageTest／GTmetrix／DebugBear 的多站比較與 SecurityHeaders／Mozilla Observatory 的安全分數。
 */
export const COMPARE_MIN_SITES = 2
export const COMPARE_MAX_SITES = 5

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'skip'

export interface CompareAudit {
  score: number
  grade: string
  durationMs: number
  finalUrl?: string
  redirectChain?: string[]
  checks: Array<{ id: string; label: string; status: CheckStatus; summary: string }>
  seo?: CompareSeo
  /** D5：請求時間分段（毫秒）；connect／tls 為 null 表示連線重用 */
  timing?: { dns: number; connect: number | null; tls: number | null; ttfb: number; download: number }
  /** 分類分數（shared/audit-insights.ts；舊報告沒有）。 */
  insights?: { categories: Record<'performance' | 'seo' | 'security' | 'bestPractices', { score: number }>; issues: Array<{ severity: string }> }
  /** C5：資源組成（只數 HTML 標籤）。 */
  /** L1：真瀏覽器量測（選填）。 */
  lab?: { score?: number | null; ttfbMs?: number | null; screenshot?: string; filmstrip?: Array<{ ms: number; image: string }>; waterfall?: Array<{ url: string; type: string; startMs: number; durationMs: number; bytes: number; thirdParty: boolean }>; loadMs?: number | null; device?: 'desktop' | 'mobile'; runs?: number; lcpMs: number | null; fcpMs: number | null; cls: number | null; tbtMs: number | null; requests: number; transferBytes: number; thirdPartyBytes: number }
  labError?: string
  composition?: { htmlBytes: number; scripts: number; inlineScripts: number; stylesheets: number; images: number; iframes: number; fonts: number; renderBlocking: number; thirdPartyHosts: string[] }
}

/** 與 server/services/site-audit/seo.ts 的 SeoSummary 同形（前端只讀）。 */
export interface CompareSeo {
  titleLength: number | null
  descriptionLength: number | null
  canonical: string | null
  openGraph: { title: boolean; description: boolean; image: boolean }
  twitterCard: string | null
  jsonLdTypes: string[]
  h1Count: number
  hreflangCount: number
  imagesMissingAlt: number
  imageCount: number
  robots: { noindex: boolean; nofollow: boolean }
  lang?: string | null
  viewport?: boolean
  favicon?: boolean
}

export interface CompareSecurity {
  score: number
  grade: string
  riskLevel: string
  findings: Array<{ category: string; severity: string }>
  fingerprint?: { server?: string | null; technologies?: string[] }
  tls?: { grade: string; protocol?: string | null } | null
}

export interface CompareSite {
  url: string
  audit?: CompareAudit | null
  security?: CompareSecurity | null
  auditError?: string | null
  securityError?: string | null
  /** C10：這個環境裡對應的 HTTP 監控（近 30 天）；沒有就 null／undefined。 */
  uptime?: CompareUptime | null
}

export interface CompareUptime { monitorName: string; uptime: number | null; avgPing: number | null; downtimeMs: number; coverage: number }

export type CompareDirection = 'higher' | 'lower' | 'status' | 'none'

export interface CompareCell { text: string; value: number | null; isBest: boolean; isWorst: boolean; differsFromBaseline: boolean }
export interface CompareRow { id: string; section: 'summary' | 'uptime' | 'lab' | 'categories' | 'composition' | 'audit' | 'seo' | 'security' | 'technology'; label: string; direction: CompareDirection; cells: CompareCell[] }

const STATUS_RANK: Record<string, number> = { pass: 3, warn: 2, skip: 1, fail: 0 }
const SEVERE = new Set(['high', 'critical'])
export const SECURITY_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  headers: 'Security headers', cookies: 'Cookies', tls: 'TLS', dns: 'DNS (SPF/DMARC)',
  fingerprint: 'Version disclosure', redirect: 'Redirects', exposure: 'Exposed files', vulnerabilities: 'Known vulnerabilities',
}

export function normalizeCompareUrls(raw: string[]): { urls: string[]; errors: string[] } {
  const urls: string[] = []
  const errors: string[] = []
  const seen = new Set<string>()
  for (const value of raw.map(v => v.trim()).filter(Boolean)) {
    let parsed: URL
    try { parsed = new URL(value) } catch { errors.push(`${value}: invalid URL — include https://`); continue }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') { errors.push(`${value}: only http(s) URLs are supported`); continue }
    const key = parsed.href.toLowerCase().replace(/\/+$/, '')
    if (seen.has(key)) { errors.push(`${value}: duplicate URL`); continue }
    seen.add(key)
    urls.push(value)
  }
  if (urls.length > COMPARE_MAX_SITES) errors.push(`Compare at most ${COMPARE_MAX_SITES} sites`)
  return { urls: urls.slice(0, COMPARE_MAX_SITES), errors }
}

/** 依方向算出最佳／最差；所有可比數值都相同時不標。 */
function rank(values: Array<number | null>, direction: CompareDirection): { best: Set<number>; worst: Set<number> } {
  const present = values.map((v, i) => [v, i] as const).filter(([v]) => v != null) as Array<readonly [number, number]>
  const best = new Set<number>(), worst = new Set<number>()
  if (direction === 'none' || present.length < 2) return { best, worst }
  const nums = present.map(([v]) => v)
  const hi = Math.max(...nums), lo = Math.min(...nums)
  if (hi === lo) return { best, worst }
  const top = direction === 'lower' ? lo : hi, bottom = direction === 'lower' ? hi : lo
  for (const [v, i] of present) { if (v === top) best.add(i); if (v === bottom) worst.add(i) }
  return { best, worst }
}

/** 沒有資料（—）或該站失敗（error）的格子不算「與基準不同」。 */
const MISSING = new Set(['—', 'error'])

function makeRow(id: string, section: CompareRow['section'], label: string, direction: CompareDirection, entries: Array<{ text: string; value: number | null }>, baseline: number): CompareRow {
  const { best, worst } = rank(entries.map(e => e.value), direction)
  const base = entries[baseline]
  return {
    id, section, label, direction,
    cells: entries.map((entry, index) => ({
      text: entry.text, value: entry.value, isBest: best.has(index), isWorst: worst.has(index),
      differsFromBaseline: index !== baseline && !!base && !MISSING.has(entry.text) && !MISSING.has(base.text) && entry.text !== base.text,
    })),
  }
}

function numberCell(value: number | null | undefined, suffix = ''): { text: string; value: number | null } {
  return value == null || Number.isNaN(value) ? { text: '—', value: null } : { text: `${value}${suffix}`, value }
}

export function buildCompareMatrix(sites: CompareSite[], baselineIndex = 0): CompareRow[] {
  const baseline = Math.min(Math.max(0, baselineIndex), Math.max(0, sites.length - 1))
  const rows: CompareRow[] = []
  rows.push(makeRow('audit-score', 'summary', 'Website audit score', 'higher', sites.map(s => s.audit ? { text: `${s.audit.score} (${s.audit.grade})`, value: s.audit.score } : { text: s.auditError ? 'error' : '—', value: null }), baseline))
  rows.push(makeRow('security-score', 'summary', 'Security score', 'higher', sites.map(s => s.security ? { text: `${s.security.score} (${s.security.grade})`, value: s.security.score } : { text: s.securityError ? 'error' : '—', value: null }), baseline))
  const TLS_RANK: Record<string, number> = { 'A+': 5, A: 4, B: 3, C: 2, F: 0 }
  if (sites.some(s => s.security?.tls)) rows.push(makeRow('tls-grade', 'summary', 'TLS grade', 'higher', sites.map(s => s.security?.tls
    ? { text: `${s.security.tls.grade}${s.security.tls.protocol ? ` · ${s.security.tls.protocol}` : ''}`, value: TLS_RANK[s.security.tls.grade] ?? null }
    : { text: s.securityError ? 'error' : '—', value: null }), baseline))
  rows.push(makeRow('response-ms', 'summary', 'Audit duration', 'lower', sites.map(s => numberCell(s.audit?.durationMs, ' ms')), baseline))
  rows.push(makeRow('severe-findings', 'summary', 'High / critical findings', 'lower', sites.map(s => s.security ? numberCell(s.security.findings.filter(f => SEVERE.has(f.severity)).length) : { text: '—', value: null }), baseline))
  rows.push(makeRow('redirects', 'summary', 'Redirect hops', 'lower', sites.map(s => s.audit ? numberCell(Math.max(0, (s.audit.redirectChain?.length || 1) - 1)) : { text: '—', value: null }), baseline))
  // D5：時間分段（WebPageTest 式）。只有新報告有；沒有的站顯示 —、不排名
  if (sites.some(s => s.audit?.timing)) {
    const ms = (value: number | null | undefined) => value == null ? { text: '—', value: null } : { text: `${value} ms`, value }
    rows.push(makeRow('ttfb', 'summary', 'Time to first byte', 'lower', sites.map(s => ms(s.audit?.timing?.ttfb)), baseline))
    rows.push(makeRow('timing-dns', 'summary', 'DNS lookup', 'lower', sites.map(s => ms(s.audit?.timing?.dns)), baseline))
    rows.push(makeRow('timing-connect', 'summary', 'TCP connect', 'lower', sites.map(s => ms(s.audit?.timing?.connect)), baseline))
    rows.push(makeRow('timing-tls', 'summary', 'TLS handshake', 'lower', sites.map(s => ms(s.audit?.timing?.tls)), baseline))
  }

  // C10：已在監控中的站，帶近 30 天可用率（UptimeRobot／Pingdom 式）；沒有監控的站顯示 —、不排名
  if (sites.some(s => s.uptime)) {
    const minutes = (ms: number) => ms < 60_000 ? `${Math.round(ms / 1000)} s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 360_000) / 10} h`
    rows.push(makeRow('uptime-monitor', 'uptime', 'Monitored as', 'none', sites.map(s => ({ text: s.uptime?.monitorName || 'not monitored', value: null })), baseline))
    rows.push(makeRow('uptime-30d', 'uptime', 'Uptime (30 days)', 'higher', sites.map(s => s.uptime?.uptime != null ? { text: `${s.uptime.uptime}%`, value: s.uptime.uptime } : { text: '—', value: null }), baseline))
    rows.push(makeRow('uptime-downtime', 'uptime', 'Downtime (30 days)', 'lower', sites.map(s => s.uptime && s.uptime.uptime != null ? { text: s.uptime.downtimeMs ? minutes(s.uptime.downtimeMs) : '0', value: s.uptime.downtimeMs } : { text: '—', value: null }), baseline))
    rows.push(makeRow('uptime-ping', 'uptime', 'Avg response (30 days)', 'lower', sites.map(s => numberCell(s.uptime?.avgPing, ' ms')), baseline))
  }

  // L1：真瀏覽器量測（Core Web Vitals，參考 PageSpeed Insights 的 lab data）
  if (sites.some(s => s.audit?.lab)) {
    const lab = (id: string, label: string, pick: (m: NonNullable<CompareAudit['lab']>) => { text: string; value: number | null }) =>
      rows.push(makeRow(`lab-${id}`, 'lab', label, 'lower', sites.map(s => s.audit?.lab ? pick(s.audit.lab) : { text: s.audit?.labError ? 'error' : '—', value: null }), baseline))
    const ms = (value: number | null) => value == null ? { text: '—', value: null } : { text: value >= 1000 ? `${Math.round(value / 100) / 10} s` : `${value} ms`, value }
    // C2：量測條件（裝置、次數）一列，讓手機與桌機的數字不會被誤讀成同一條件
    rows.push(makeRow('lab-conditions', 'lab', 'Measured on', 'none', sites.map(s => {
      const m = s.audit?.lab
      if (!m) return { text: s.audit?.labError ? 'error' : '—', value: null }
      const device = m.device === 'mobile' ? 'Mobile' : 'Desktop'
      return { text: m.runs === 3 ? `${device}, median of 3 runs` : device, value: null }
    }), baseline))
    rows.push(makeRow('lab-score', 'lab', 'Lab performance score', 'higher', sites.map(s => { const value = s.audit?.lab?.score ?? null; return value == null ? { text: s.audit?.labError ? 'error' : '—', value: null } : { text: String(value), value } }), baseline))
    lab('lcp', 'Largest Contentful Paint', m => ms(m.lcpMs))
    lab('cls', 'Cumulative Layout Shift', m => m.cls == null ? { text: '—', value: null } : { text: String(m.cls), value: m.cls })
    lab('tbt', 'Total Blocking Time', m => ms(m.tbtMs))
    lab('fcp', 'First Contentful Paint', m => ms(m.fcpMs))
    if (sites.some(s => s.audit?.lab?.ttfbMs != null)) lab('ttfb', 'Time to First Byte', m => ms(m.ttfbMs ?? null))
    lab('requests', 'Requests', m => numberCell(m.requests))
    lab('weight', 'Page weight', m => ({ text: `${Math.round(m.transferBytes / 1024)} KB`, value: m.transferBytes }))
    lab('third-party', 'Third-party weight', m => ({ text: `${Math.round(m.thirdPartyBytes / 1024)} KB`, value: m.thirdPartyBytes }))
  }

  // 分類分數（Lighthouse 式）：只有新報告有
  if (sites.some(s => s.audit?.insights)) {
    const categoryRow = (id: 'performance' | 'seo' | 'security' | 'bestPractices', label: string) => rows.push(makeRow(`category-${id}`, 'categories', label, 'higher',
      sites.map(s => s.audit?.insights ? numberCell(s.audit.insights.categories[id].score) : { text: s.auditError ? 'error' : '—', value: null }), baseline))
    categoryRow('performance', 'Performance'); categoryRow('seo', 'SEO'); categoryRow('security', 'Security'); categoryRow('bestPractices', 'Best practices')
    rows.push(makeRow('issue-errors', 'categories', 'Audit errors', 'lower', sites.map(s => s.audit?.insights ? numberCell(s.audit.insights.issues.filter(i => i.severity === 'error').length) : { text: '—', value: null }), baseline))
    rows.push(makeRow('issue-warnings', 'categories', 'Audit warnings', 'lower', sites.map(s => s.audit?.insights ? numberCell(s.audit.insights.issues.filter(i => i.severity === 'warning').length) : { text: '—', value: null }), baseline))
  }
  // C5：頁面組成（參考 sitespeed.io Page X-ray）：數 HTML 裡的資源標籤與第三方網域
  if (sites.some(s => s.audit?.composition)) {
    const comp = (id: string, label: string, pick: (c: NonNullable<CompareAudit['composition']>) => { text: string; value: number | null }, direction: CompareDirection = 'lower') =>
      rows.push(makeRow(`comp-${id}`, 'composition', label, direction, sites.map(s => s.audit?.composition ? pick(s.audit.composition) : { text: s.auditError ? 'error' : '—', value: null }), baseline))
    comp('html', 'HTML size', c => ({ text: `${Math.round(c.htmlBytes / 1024)} KB`, value: c.htmlBytes }))
    comp('scripts', 'External scripts', c => numberCell(c.scripts))
    comp('inline-scripts', 'Inline scripts', c => numberCell(c.inlineScripts))
    comp('render-blocking', 'Render-blocking scripts', c => numberCell(c.renderBlocking))
    comp('stylesheets', 'Stylesheets', c => numberCell(c.stylesheets))
    comp('images', 'Images', c => numberCell(c.images), 'none')
    comp('iframes', 'Iframes', c => numberCell(c.iframes))
    comp('third-party', 'Third-party domains', c => numberCell(c.thirdPartyHosts.length))
    comp('third-party-list', 'Third-party hosts', c => ({ text: c.thirdPartyHosts.slice(0, 8).join(', ') + (c.thirdPartyHosts.length > 8 ? ` +${c.thirdPartyHosts.length - 8}` : '') || '—', value: null }), 'none')
  }

  const checkIds: Array<{ id: string; label: string }> = []
  for (const site of sites) for (const check of site.audit?.checks || []) if (!checkIds.some(c => c.id === check.id)) checkIds.push({ id: check.id, label: check.label })
  for (const { id, label } of checkIds) {
    rows.push(makeRow(`check-${id}`, 'audit', label, 'status', sites.map(site => {
      const check = site.audit?.checks.find(c => c.id === id)
      return check ? { text: `${check.status} · ${check.summary}`, value: STATUS_RANK[check.status] ?? null } : { text: '—', value: null }
    }), baseline))
  }

  // SEO（P8-C6）：值用於排名，文字給人看；標題 30–60、描述 70–160 字元視為合適（常見 SEO 工具建議）
  if (sites.some(s => s.audit?.seo)) {
    const seoRow = (id: string, label: string, direction: CompareDirection, pick: (seo: CompareSeo) => { text: string; value: number | null }) =>
      rows.push(makeRow(`seo-${id}`, 'seo', label, direction, sites.map(site => site.audit?.seo ? pick(site.audit.seo) : { text: site.auditError ? 'error' : '—', value: null }), baseline))
    const inRange = (length: number | null, min: number, max: number) => length == null ? { text: 'missing', value: 0 } : { text: `${length} chars`, value: length >= min && length <= max ? 2 : 1 }
    seoRow('title', 'Title length', 'higher', seo => inRange(seo.titleLength, 30, 60))
    seoRow('description', 'Meta description', 'higher', seo => inRange(seo.descriptionLength, 70, 160))
    seoRow('canonical', 'Canonical URL', 'higher', seo => seo.canonical ? { text: 'yes', value: 1 } : { text: 'missing', value: 0 })
    seoRow('robots', 'Indexable (robots)', 'higher', seo => seo.robots.noindex ? { text: 'noindex', value: 0 } : { text: seo.robots.nofollow ? 'index, nofollow' : 'index', value: 1 })
    seoRow('og', 'Open Graph (title/description/image)', 'higher', seo => {
      const count = Number(seo.openGraph.title) + Number(seo.openGraph.description) + Number(seo.openGraph.image)
      return { text: `${count}/3`, value: count }
    })
    seoRow('twitter', 'Twitter card', 'higher', seo => seo.twitterCard ? { text: seo.twitterCard, value: 1 } : { text: 'missing', value: 0 })
    seoRow('jsonld', 'Structured data (JSON-LD)', 'higher', seo => seo.jsonLdTypes.length ? { text: seo.jsonLdTypes.join(', '), value: seo.jsonLdTypes.length } : { text: 'none', value: 0 })
    seoRow('h1', 'H1 headings', 'higher', seo => ({ text: String(seo.h1Count), value: seo.h1Count === 1 ? 1 : 0 }))
    seoRow('hreflang', 'hreflang alternates', 'none', seo => ({ text: String(seo.hreflangCount), value: null }))
    seoRow('alt', 'Images missing alt', 'lower', seo => ({ text: `${seo.imagesMissingAlt}/${seo.imageCount}`, value: seo.imagesMissingAlt }))
    // 舊報告沒有這三欄（undefined）時顯示 —，不參與排名
    const optional = (value: boolean | undefined, yes: string) => value === undefined ? { text: '—', value: null } : value ? { text: yes, value: 1 } : { text: 'missing', value: 0 }
    seoRow('lang', 'Language (html lang)', 'higher', seo => seo.lang === undefined ? { text: '—', value: null } : seo.lang ? { text: seo.lang, value: 1 } : { text: 'missing', value: 0 })
    seoRow('viewport', 'Mobile viewport', 'higher', seo => optional(seo.viewport, 'yes'))
    seoRow('favicon', 'Favicon', 'higher', seo => optional(seo.favicon, 'yes'))
  }

  // 安全標頭逐項並排（參考 securityheaders.com）：從健檢的 headers 檢查解析，不需要另外送請求
  const headerStates = sites.map(site => securityHeaderStates(site))
  if (headerStates.some(Boolean)) {
    for (const label of SECURITY_HEADER_LABELS) {
      rows.push(makeRow(`header-${label.toLowerCase()}`, 'security', `${label} header`, 'higher', headerStates.map(state => {
        const value = state?.[label]
        return value === undefined ? { text: '—', value: null } : value ? { text: 'present', value: 1 } : { text: 'missing', value: 0 }
      }), baseline))
    }
  }

  const categories = Object.keys(SECURITY_CATEGORY_LABELS).filter(category => sites.some(s => s.security?.findings.some(f => f.category === category)))
  for (const category of categories) {
    rows.push(makeRow(`security-${category}`, 'security', SECURITY_CATEGORY_LABELS[category]!, 'lower', sites.map(site => site.security
      ? numberCell(site.security.findings.filter(f => f.category === category).length)
      : { text: '—', value: null }), baseline))
  }

  if (sites.some(s => s.security?.fingerprint)) {
    rows.push(makeRow('server', 'technology', 'Server', 'none', sites.map(s => ({ text: s.security?.fingerprint?.server || '—', value: null })), baseline))
    rows.push(makeRow('technologies', 'technology', 'Technologies', 'none', sites.map(s => ({ text: (s.security?.fingerprint?.technologies || []).join(', ') || '—', value: null })), baseline))
    // P8-C7：每項技術一列（參考 Wappalyzer／BuiltWith 並排）：✓／—，標出共同或獨有
    for (const tech of technologyUnion(sites)) {
      const has = sites.map(s => !!s.security?.fingerprint && (s.security.fingerprint.technologies || []).some(t => t.toLowerCase() === tech.toLowerCase()))
      const scanned = sites.filter(s => s.security?.fingerprint).length
      const count = has.filter(Boolean).length
      const scope = count === scanned && scanned > 1 ? 'shared' : count === 1 ? 'unique' : `${count}/${scanned}`
      rows.push(makeRow(`tech-${tech.toLowerCase()}`, 'technology', `${tech} (${scope})`, 'none', sites.map((s, i) => ({ text: !s.security?.fingerprint ? '—' : has[i] ? '✓' : '✗', value: null })), baseline))
    }
  }
  return rows
}

/** 所有站偵測到的技術（不分大小寫去重；先出現的寫法為準），共同的排前面。 */
export function technologyUnion(sites: CompareSite[]): string[] {
  const seen = new Map<string, { name: string; count: number; order: number }>()
  for (const site of sites) {
    for (const tech of new Set(site.security?.fingerprint?.technologies || [])) {
      const key = tech.toLowerCase()
      const entry = seen.get(key)
      if (entry) entry.count++
      else seen.set(key, { name: tech, count: 1, order: seen.size })
    }
  }
  return [...seen.values()].sort((a, b) => b.count - a.count || a.order - b.order).slice(0, 40).map(entry => entry.name)
}

/** 每站領先列數（用於分數卡「勝出 N 項」）。 */
/** C8：基準站落後的地方（DebugBear／GTmetrix 的「競品領先處」）：基準站那一格是最差、且有別站是最佳。 */
export interface CompareGap { rowId: string; section: CompareRow['section']; label: string; yours: string; best: string; bestIndex: number }
const GAP_PRIORITY: CompareRow['section'][] = ['summary', 'uptime', 'lab', 'categories', 'security', 'composition', 'seo', 'audit', 'technology']
export function baselineGaps(rows: CompareRow[], baselineIndex = 0, limit = 8): CompareGap[] {
  const gaps: CompareGap[] = []
  for (const row of rows) {
    if (row.direction === 'none') continue
    const mine = row.cells[baselineIndex]
    const bestIndex = row.cells.findIndex((cell, index) => index !== baselineIndex && cell.isBest)
    if (!mine?.isWorst || bestIndex < 0) continue
    gaps.push({ rowId: row.id, section: row.section, label: row.label, yours: mine.text, best: row.cells[bestIndex]!.text, bestIndex })
  }
  return gaps.sort((a, b) => GAP_PRIORITY.indexOf(a.section) - GAP_PRIORITY.indexOf(b.section)).slice(0, limit)
}

export function winsPerSite(rows: CompareRow[], siteCount: number): number[] {
  const wins = new Array(siteCount).fill(0)
  for (const row of rows) row.cells.forEach((cell, index) => { if (cell.isBest) wins[index] += 1 })
  return wins
}

function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return `"${safe.replace(/"/g, '""')}"`
}

export function compareCsv(sites: CompareSite[], rows: CompareRow[], baselineIndex = 0): string {
  const header = ['Section', 'Check', ...sites.map((site, index) => `${index === baselineIndex ? '[baseline] ' : ''}${site.url}`)]
  return [header.map(csvCell).join(','), ...rows.map(row => [row.section, row.label, ...row.cells.map(cell => cell.text)].map(csvCell).join(','))].join('\n')
}

const SECURITY_HEADER_LABELS = ['HSTS', 'CSP', 'X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy', 'Permissions-Policy'] as const
/** 健檢 headers 檢查 → 每個標頭有沒有；pass＝全有（http 網址不檢查 HSTS）；沒有這項檢查回 null。 */
export function securityHeaderStates(site: CompareSite): Partial<Record<typeof SECURITY_HEADER_LABELS[number], boolean>> | null {
  const check = site.audit?.checks?.find(item => item.id === 'headers')
  if (!check) return null
  const isHttp = /^http:/i.test(site.url)
  const missing = check.status === 'pass' ? [] : (/^Missing \d+: (.+)$/.exec(check.summary || '')?.[1] || '').split(',').map(label => label.trim()).filter(Boolean)
  if (check.status !== 'pass' && !missing.length) return null
  const states: Partial<Record<typeof SECURITY_HEADER_LABELS[number], boolean>> = {}
  for (const label of SECURITY_HEADER_LABELS) {
    if (label === 'HSTS' && isHttp) continue
    states[label] = !missing.includes(label)
  }
  return states
}
