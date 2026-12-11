// 開源資安資料庫整合：全部使用公開、免金鑰的端點，個人模式也能更新。
// 所有 URL 都是寫死的常數（不接受使用者輸入），抓取有 timeout／大小上限／快取，
// 產出的規則通過 securityRuleSchema 後才寫入，且只做安全字串＋版本上限比對。
import type { SecurityRuleInput } from '../../utils/security-rule-input'

export const FEED_SOURCES = ['CISA KEV', 'OSV', 'NVD API 2.0', 'GitHub Advisory', 'OWASP Top 10', 'EUVD', 'CIRCL'] as const
export type FeedSource = typeof FEED_SOURCES[number]

/**
 * 還沒存過設定時預設勾選的來源（與 utils/feed-licenses.ts 的 RECOMMENDED_FEED_SOURCES 相同，unit test 對齊）。
 * - CISA KEV：已知遭實際利用的漏洞，必要。
 * - NVD API 2.0：CVE 主資料，產品名取自 CPE，網站指紋比得到。
 * - OWASP Top 10：內建規則的分類來源，不需連外。
 * - EUVD：歐盟 CVE 彙整，補 NVD 延遲；授權未確認，企業模式由前端排除。
 * OSV／GitHub Advisory／CIRCL 的簽章多是套件名（npm、PyPI 等），對被動網站掃描幫助小且曾造成誤報，保留可選、不預設。
 */
export const RECOMMENDED_FEED_SOURCES: readonly FeedSource[] = ['CISA KEV', 'NVD API 2.0', 'OWASP Top 10', 'EUVD']

const MAX_BYTES = 12_000_000
const MAX_RULES_PER_FEED = 60
const CACHE_TTL_MS = 6 * 60 * 60 * 1000
const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json'
const NVD_URL = 'https://services.nvd.nist.gov/rest/json/cves/2.0'
const GH_URL = 'https://api.github.com/advisories?per_page=100&sort=updated&direction=desc'
const OSV_URL = 'https://api.osv.dev/v1/querybatch'
const EUVD_URL = 'https://euvdservices.enisa.europa.eu/api/lastvulnerabilities'
// CIRCL 的 /api/last 回傳全部（>14MB，超過安全上限）；/last/5 約 8MB 仍在上限內。
const CIRCL_URL = 'https://cve.circl.lu/api/last/5'

type Json = Record<string, any>
const cache = new Map<FeedSource, { at: number; rules: SecurityRuleInput[] }>()

function clean(value: unknown, max = 4000): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}
function signature(value: unknown): string {
  return clean(value, 160).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120)
}
function key(prefix: string, id: unknown): string {
  return `${prefix}-${signature(id).slice(0, 100)}`.slice(0, 120)
}
function version(value: unknown): string | undefined {
  const found = /\d+(?:\.\d+){1,3}/.exec(clean(value, 120))
  if (!found) return undefined
  const parts = found[0].split('.')
  return parts.length >= 2 ? parts.slice(0, 4).join('.') : `${found[0]}.0`
}
function severity(value: unknown): SecurityRuleInput['severity'] {
  const v = clean(value, 20).toLowerCase()
  if (['critical', 'high', 'medium', 'low', 'info'].includes(v)) return v as SecurityRuleInput['severity']
  return 'high'
}
function webUrl(value: unknown, fallback: string): string {
  try {
    const url = new URL(clean(value, 512))
    if (['http:', 'https:'].includes(url.protocol)) return url.href
  } catch { /* use fallback */ }
  return fallback
}
function refs(items: unknown, fallback: string): string[] {
  const out = [fallback]
  for (const item of Array.isArray(items) ? items.slice(0, 19) : []) {
    try {
      const url = new URL(String(item))
      if (['http:', 'https:'].includes(url.protocol)) out.push(url.href)
    } catch { /* skip */ }
  }
  return [...new Set(out)].slice(0, 20)
}
function cwes(items: unknown): string[] {
  return (Array.isArray(items) ? items : []).map(item => {
    const value = clean(item, 20)
    return /^CWE-\d+$/.test(value) ? value : ''
  }).filter(Boolean).slice(0, 20)
}

function rule(input: Omit<SecurityRuleInput, 'refs' | 'cwe' | 'active'> & Partial<Pick<SecurityRuleInput, 'refs' | 'cwe' | 'active'>>): SecurityRuleInput {
  return { refs: [], cwe: [], active: true, ...input }
}

async function fetchJson(url: string, init: RequestInit = {}): Promise<Json> {
  const response = await fetch(url, {
    ...init,
    redirect: 'manual',
    signal: AbortSignal.timeout(20_000),
    headers: { accept: 'application/json', 'user-agent': 'SealWatch-OpenSourceFeed/1.0', ...(init.headers || {}) },
  })
  if (!response.ok) throw new Error(`Feed HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`)
  const declared = Number(response.headers.get('content-length') || 0)
  if (declared > MAX_BYTES) throw new Error('Feed exceeds size limit')
  const text = await response.text()
  if (text.length > MAX_BYTES) throw new Error('Feed exceeds size limit')
  return JSON.parse(text) as Json
}

export function parseKevFeed(json: Json): SecurityRuleInput[] {
  const rows = Array.isArray(json?.vulnerabilities) ? json.vulnerabilities : []
  return rows.slice(0, MAX_RULES_PER_FEED).map((item: any) => {
    const sig = signature(item.product || item.vendorProject)
    if (!sig) return null
    return rule({
      key: key('kev', item.cveID || item.vulnerabilityName),
      source: 'CISA KEV', sourceUrl: KEV_URL,
      product: clean(item.product || item.vendorProject, 120), signature: sig,
      severity: 'critical', title: clean(item.vulnerabilityName || item.cveID, 300),
      detail: clean(item.notes || item.vulnerabilityName, 4000),
      recommendation: 'Apply the vendor patch or remove the affected product; this CVE is in CISA KEV.',
      refs: refs([`https://nvd.nist.gov/vuln/detail/${item.cveID}`], KEV_URL),
      cwe: cwes(item.cwes),
    })
  }).filter(Boolean) as SecurityRuleInput[]
}

export function parseNvdFeed(json: Json): SecurityRuleInput[] {
  const rows = Array.isArray(json?.vulnerabilities) ? json.vulnerabilities : []
  const out: SecurityRuleInput[] = []
  for (const item of rows) {
    if (out.length >= MAX_RULES_PER_FEED) break
    const cve = item?.cve || {}
    const id = clean(cve.id, 40)
    const match = Array.isArray(cve.configurations)
      ? cve.configurations.flatMap((c: any) => Array.isArray(c.nodes) ? c.nodes : []).flatMap((n: any) => Array.isArray(n.cpeMatch) ? n.cpeMatch : []).find((m: any) => m.criteria)
      : null
    const parts = String(match?.criteria || '').split(':')
    const sig = signature(parts[4] || id)
    if (!sig) continue
    const metric = cve.metrics?.cvssMetricV31?.[0]?.cvssData || cve.metrics?.cvssMetricV30?.[0]?.cvssData || {}
    const description = Array.isArray(cve.descriptions) ? cve.descriptions.find((d: any) => d.lang === 'en')?.value : ''
    out.push(rule({
      key: key('nvd', id), source: 'NVD', sourceUrl: `https://nvd.nist.gov/vuln/detail/${id}`,
      product: clean(parts[4] || id, 120), signature: sig,
      ...(version(match?.versionEndExcluding || match?.versionEndIncluding) ? { maxVersion: version(match.versionEndExcluding || match.versionEndIncluding) } : {}),
      severity: severity(metric.baseSeverity), title: clean(description || id, 300),
      detail: clean(description || 'NVD vulnerability record', 4000),
      recommendation: 'Upgrade to a version outside the affected range.',
      refs: refs([`https://nvd.nist.gov/vuln/detail/${id}`], 'https://nvd.nist.gov/'),
      cwe: cwes(Array.isArray(cve.cweConfiguration) ? cve.cweConfiguration.map((c: any) => c.description?.[0]?.value) : []),
    }))
  }
  return out
}

export function parseGithubFeed(json: Json): SecurityRuleInput[] {
  const rows = Array.isArray(json) ? json : Array.isArray(json?.advisories) ? json.advisories : []
  const out: SecurityRuleInput[] = []
  for (const item of rows) {
    if (out.length >= MAX_RULES_PER_FEED) break
    const pkg = item.vulnerabilities?.[0]?.package?.name
    const sig = signature(pkg || item.ghsa_id)
    if (!sig) continue
    const url = webUrl(item.html_url, 'https://github.com/advisories')
    out.push(rule({
      key: key('ghsa', item.ghsa_id || item.cve_id), source: 'GitHub Advisory', sourceUrl: url,
      product: clean(pkg || item.ghsa_id, 120), signature: sig,
      ...(version(item.vulnerabilities?.[0]?.vulnerable_version_range) ? { maxVersion: version(item.vulnerabilities[0].vulnerable_version_range) } : {}),
      severity: severity(item.severity), title: clean(item.summary || item.ghsa_id, 300),
      detail: clean(item.description || item.summary || 'GitHub Security Advisory', 4000),
      recommendation: 'Upgrade to a patched version listed in the advisory.',
      refs: refs([item.html_url, item.cve_id ? `https://nvd.nist.gov/vuln/detail/${item.cve_id}` : ''], 'https://github.com/advisories'),
    }))
  }
  return out
}

export function parseOsvFeed(responses: Json[]): SecurityRuleInput[] {
  const out: SecurityRuleInput[] = []
  for (const response of responses) {
    for (const item of Array.isArray(response?.vulns) ? response.vulns : []) {
      if (out.length >= MAX_RULES_PER_FEED) break
      const pkg = item.affected?.[0]?.package?.name
      const sig = signature(pkg || item.id)
      if (!sig) continue
      const fixed = item.affected?.[0]?.ranges?.flatMap((r: any) => Array.isArray(r.events) ? r.events : []).map((e: any) => e.fixed).find(Boolean)
      out.push(rule({
        key: key('osv', item.id), source: 'OSV', sourceUrl: `https://osv.dev/vulnerability/${item.id}`,
        product: clean(pkg || item.id, 120), signature: sig,
        ...(version(fixed) ? { maxVersion: version(fixed) } : {}),
        severity: severity(item.database_specific?.severity || item.severity), title: clean(item.summary || item.id, 300),
        detail: clean(item.details || item.summary || 'OSV vulnerability record', 4000),
        recommendation: 'Upgrade to the fixed version published in OSV.',
        refs: refs(item.references?.map((r: any) => r.url), 'https://osv.dev/'),
      }))
    }
  }
  return out
}

/** 歐盟 EUVD（ENISA）公開 API：免金鑰、JSON，轉成既有 SecurityRule 格式。 */
export function parseEuvdFeed(json: Json): SecurityRuleInput[] {
  const rows = Array.isArray(json) ? json : []
  const out: SecurityRuleInput[] = []
  for (const item of rows) {
    if (out.length >= MAX_RULES_PER_FEED) break
    const id = clean(item.id, 40)
    const alias = Array.isArray(item.aliases) ? item.aliases.find((a: unknown) => /^CVE-\d{4}-\d+$/.test(clean(a, 40))) : ''
    const sig = signature(alias || clean(item.enisaIdVendor, 120) || id)
    if (!sig) continue
    const score = Number(item.baseScore)
    out.push(rule({
      key: key('euvd', alias || id), source: 'EUVD', sourceUrl: `https://euvd.enisa.europa.eu/vulnerability/${id}`,
      product: clean(item.enisaIdVendor || alias || id, 120), signature: sig,
      severity: Number.isFinite(score) ? (score >= 9 ? 'critical' : score >= 7 ? 'high' : score >= 4 ? 'medium' : 'low') : 'high',
      title: clean(item.description || id, 300),
      detail: clean(item.description || 'EUVD vulnerability record', 4000),
      recommendation: 'Apply the remediation published in the EUVD record.',
      refs: refs(Array.isArray(item.references) ? item.references.map((r: any) => (typeof r === 'string' ? r : r?.url)) : [], 'https://euvd.enisa.europa.eu/'),
      cwe: cwes([]),
    }))
  }
  return out
}

/** CIRCL Vulnerability-Lookup 公開 API：免金鑰、JSON，取套件名與 CVE alias。 */
export function parseCirclFeed(json: Json): SecurityRuleInput[] {
  const rows = Array.isArray(json) ? json : []
  const out: SecurityRuleInput[] = []
  for (const item of rows) {
    if (out.length >= MAX_RULES_PER_FEED) break
    const aliases = Array.isArray(item.aliases) ? item.aliases : []
    const cve = aliases.find((a: unknown) => /^CVE-\d{4}-\d+$/.test(clean(a, 40)))
    const pkg = clean(item.affected?.[0]?.package?.name, 120)
    const sig = signature(pkg || cve || clean(item.id, 120))
    if (!sig) continue
    const fixed = item.affected?.[0]?.ranges?.flatMap((r: any) => Array.isArray(r.events) ? r.events : []).map((e: any) => e.fixed).find(Boolean)
    out.push(rule({
      key: key('circl', cve || clean(item.id, 100)), source: 'CIRCL', sourceUrl: `https://cve.circl.lu/vuln/${clean(item.id, 60)}`,
      product: pkg || clean(cve || item.id, 120), signature: sig,
      ...(version(fixed) ? { maxVersion: version(fixed) } : {}),
      severity: severity(item.severity), title: clean(item.details || cve || clean(item.id, 100), 300),
      detail: clean(item.details || 'CIRCL vulnerability record', 4000),
      recommendation: 'Upgrade to the fixed version listed in the vulnerability record.',
      refs: refs([...aliases.map((a: any) => `https://nvd.nist.gov/vuln/detail/${a}`), ...(Array.isArray(item.references) ? item.references : [])], 'https://cve.circl.lu/'),
      cwe: cwes([]),
    }))
  }
  return out
}

/**
 * FIRST EPSS 風險分數：只做增強，不當獨立規則源（EPSS 只有 CVE＋機率，沒有 product／signature）。
 * 以逗號分隔批量查詢，每次最多 100 個 CVE，回傳 CVE → { epss, percentile }。
 * 公開免金鑰；所有 URL 都是寫死的，不接受使用者輸入。
 */
export async function fetchEpssScores(cves: string[]): Promise<Record<string, { epss: number; percentile: number }>> {
  const out: Record<string, { epss: number; percentile: number }> = {}
  const unique = [...new Set(cves.map(c => clean(c, 40)).filter(c => /^CVE-\d{4}-\d+$/.test(c)))].slice(0, 100)
  for (let i = 0; i < unique.length; i += 50) {
    const batch = unique.slice(i, i + 50)
    try {
      const json = await fetchJson(`https://api.first.org/data/v1/epss?cve=${encodeURIComponent(batch.join(','))}`)
      for (const item of Array.isArray(json?.data) ? json.data : []) {
        const cve = clean(item.cve, 40)
        const epss = Number(item.epss), percentile = Number(item.percentile)
        if (/^CVE-\d{4}-\d+$/.test(cve) && Number.isFinite(epss) && Number.isFinite(percentile)) {
          out[cve] = { epss, percentile }
        }
      }
    } catch { /* 單批失敗不影響其他批次 */ }
  }
  return out
}

export interface FeedCredentials { nvdApiKey?: string; githubToken?: string }

export async function fetchFeed(source: FeedSource, products: string[] = [], credentials: FeedCredentials = {}): Promise<{ rules: SecurityRuleInput[]; cached: boolean }> {
  const hit = cache.get(source)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return { rules: hit.rules, cached: true }
  let rules: SecurityRuleInput[]
  if (source === 'CISA KEV') rules = parseKevFeed(await fetchJson(KEV_URL))
  else if (source === 'NVD API 2.0') {
    const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString()
    const until = new Date().toISOString()
    // NVD 2.0 requires pubStartDate and pubEndDate together.
    const url = `${NVD_URL}?resultsPerPage=500&pubStartDate=${encodeURIComponent(since)}&pubEndDate=${encodeURIComponent(until)}`
    rules = parseNvdFeed(await fetchJson(url, credentials.nvdApiKey ? { headers: { apiKey: credentials.nvdApiKey } } : {}))
  } else if (source === 'GitHub Advisory') rules = parseGithubFeed(await fetchJson(GH_URL, credentials.githubToken ? {
    headers: { authorization: `Bearer ${credentials.githubToken}`, accept: 'application/vnd.github+json' },
  } : {}))
  else if (source === 'OSV') {
    // OSV requires an ecosystem; querybatch keeps this to one bounded request.
    const ecosystems = ['npm', 'PyPI', 'Maven']
    // OSV names are case-sensitive; use lowercase catalog products plus common packages.
    const names = [...new Set([...products.map(name => name.toLowerCase()), 'jquery', 'lodash', 'axios', 'express', 'django', 'flask', 'requests', 'log4j'])]
      .filter(name => /^[a-z0-9._-]+$/.test(name)).slice(0, 10)
    const queries = names.flatMap(name => ecosystems.map(ecosystem => ({ package: { name, ecosystem } })))
    let results: Json[]
    try {
      const response = await fetchJson(OSV_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ queries }) })
      results = Array.isArray(response?.results) ? response.results : []
    } catch {
      // Some runtimes reject large querybatch payloads; fall back to bounded single queries.
      results = []
      for (const name of names.slice(0, 8)) {
        try {
          results.push(await fetchJson('https://api.osv.dev/v1/query', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ package: { name, ecosystem: 'npm' } }),
          }))
        } catch { /* one bad package must not abort the whole feed */ }
      }
    }
    rules = parseOsvFeed(results)
  } else if (source === 'EUVD') rules = parseEuvdFeed(await fetchJson(EUVD_URL))
  else if (source === 'CIRCL') rules = parseCirclFeed(await fetchJson(CIRCL_URL))
  else rules = []
  cache.set(source, { at: Date.now(), rules })
  return { rules, cached: false }
}

export function clearFeedCache(): void { cache.clear() }
