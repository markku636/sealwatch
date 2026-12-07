// 可爬取性檢查（robots.txt＋sitemap）：參考 Lighthouse SEO「robots.txt is valid」與
// Ahrefs／Semrush 站台健檢的 sitemap 檢查。固定只多送兩個 GET（robots.txt、一份 sitemap），
// 走與首頁相同的 fetcher（SSRF 檢查、1 MB 上限、最多 2 跳轉址）。不影響健檢總分。
import { parseRobots, robotsAllows } from '../security-scan/crawl'
import { HttpCheckError } from '../monitor/checkers/http-request'
import type { AuditCheck, AuditFetcher, AuditStatus } from './audit'

export interface CrawlabilityInfo {
  robots: { status: number | null; disallowsPage: boolean; sitemaps: string[] }
  sitemap: { url: string; status: number | null; kind: 'urlset' | 'index' | 'too-large' | null; entries: number | null }
}

const SITEMAP_LINE = /^\s*sitemap\s*:\s*(\S+)/gim

function errorCode(error: unknown): string {
  return error instanceof HttpCheckError ? error.code : error instanceof Error ? error.message.slice(0, 120) : 'UNKNOWN_ERROR'
}

function looksLikeHtml(contentType: string, body: string): boolean {
  return /html/i.test(contentType) || /^\s*(<!doctype html|<html)/i.test(body.slice(0, 512))
}

/** 從 robots.txt 取 Sitemap: 行（只收 http(s)，最多 5 筆）。 */
export function robotsSitemaps(text: string): string[] {
  const urls: string[] = []
  for (const match of text.slice(0, 65_536).matchAll(SITEMAP_LINE)) {
    try {
      const url = new URL(match[1]!)
      if ((url.protocol === 'https:' || url.protocol === 'http:') && !urls.includes(url.href)) urls.push(url.href)
    } catch { /* 無效網址略過 */ }
    if (urls.length >= 5) break
  }
  return urls
}

/** sitemap 內容：<urlset> 數 <loc>，<sitemapindex> 數子 sitemap；都不是回 null。 */
export function parseSitemap(body: string): { kind: 'urlset' | 'index'; entries: number } | null {
  const head = body.slice(0, 4096)
  const kind = /<sitemapindex[\s>]/i.test(head) ? 'index' : /<urlset[\s>]/i.test(head) ? 'urlset' : null
  if (!kind) return null
  return { kind, entries: (body.match(/<loc[\s>]/gi) || []).length }
}

export async function checkCrawlability(pageUrl: string, fetcher: AuditFetcher): Promise<{ check: AuditCheck; info: CrawlabilityInfo }> {
  const page = new URL(pageUrl)
  const origin = page.origin
  const detail: string[] = []
  const problems: string[] = []
  let status: AuditStatus = 'pass'
  const worse = (next: AuditStatus) => { if (next === 'fail' || (next === 'warn' && status === 'pass')) status = next }

  // 1) robots.txt
  const robots: CrawlabilityInfo['robots'] = { status: null, disallowsPage: false, sitemaps: [] }
  try {
    const result = await fetcher(`${origin}/robots.txt`, 'GET')
    robots.status = result.status
    if (result.status >= 200 && result.status < 300) {
      if (looksLikeHtml(String(result.headers['content-type'] || ''), result.body)) {
        worse('warn'); problems.push('robots.txt returns HTML')
        detail.push('robots.txt 回的是 HTML（多半是 SPA 的軟 404），爬蟲會當作沒有規則')
      } else {
        const rules = parseRobots(result.body)
        robots.sitemaps = robotsSitemaps(result.body)
        robots.disallowsPage = !robotsAllows(rules, `${page.pathname}${page.search}`)
        detail.push(`robots.txt：${rules.disallow.length} 條 Disallow、${rules.allow.length} 條 Allow（User-agent: *）`)
        if (robots.disallowsPage) {
          worse('fail'); problems.push('robots.txt blocks this page')
          detail.push(`robots.txt 禁止爬取 ${page.pathname}——搜尋引擎不會收錄這一頁`)
        }
      }
    } else if (result.status === 404 || result.status === 410) {
      detail.push('沒有 robots.txt（等同全部允許）')
    } else if (result.status >= 500) {
      worse('warn'); problems.push(`robots.txt HTTP ${result.status}`)
      detail.push(`robots.txt 回 HTTP ${result.status}：Google 在 5xx 期間會暫停爬取整個網站`)
    } else {
      detail.push(`robots.txt 回 HTTP ${result.status}`)
    }
  } catch (error) {
    worse('warn'); problems.push('robots.txt unreachable')
    detail.push(`robots.txt 無法取得：${errorCode(error)}`)
  }

  // 2) sitemap：robots.txt 宣告的第一份，否則 /sitemap.xml
  const sitemapUrl = robots.sitemaps[0] || `${origin}/sitemap.xml`
  const sitemap: CrawlabilityInfo['sitemap'] = { url: sitemapUrl, status: null, kind: null, entries: null }
  try {
    const result = await fetcher(sitemapUrl, 'GET')
    sitemap.status = result.status
    const parsed = result.status >= 200 && result.status < 300 ? parseSitemap(result.body) : null
    if (parsed) {
      sitemap.kind = parsed.kind
      sitemap.entries = parsed.entries
      detail.push(parsed.kind === 'index' ? `sitemap 索引：${parsed.entries} 份子 sitemap（${sitemapUrl}）` : `sitemap：${parsed.entries} 個網址（${sitemapUrl}）`)
      if (!parsed.entries) { worse('warn'); problems.push('sitemap is empty'); detail.push('sitemap 是空的') }
    } else if (result.status >= 200 && result.status < 300) {
      worse('warn'); problems.push('sitemap is not XML')
      detail.push(`${sitemapUrl} 不是 sitemap XML（${looksLikeHtml(String(result.headers['content-type'] || ''), result.body) ? '回的是 HTML' : '找不到 <urlset> 或 <sitemapindex>'}）`)
    } else {
      worse('warn'); problems.push(robots.sitemaps.length ? `declared sitemap HTTP ${result.status}` : 'no sitemap')
      detail.push(robots.sitemaps.length ? `robots.txt 宣告的 sitemap 回 HTTP ${result.status}` : '找不到 sitemap（/sitemap.xml，robots.txt 也沒宣告）')
    }
  } catch (error) {
    if (error instanceof HttpCheckError && error.code === 'RESPONSE_TOO_LARGE') {
      sitemap.kind = 'too-large'
      detail.push(`sitemap 超過 1 MB，未逐筆解析（${sitemapUrl}）`)
    } else {
      worse('warn'); problems.push('sitemap unreachable')
      detail.push(`sitemap 無法取得：${errorCode(error)}`)
    }
  }

  const summary = problems.length
    ? problems.join(' · ')
    : `robots.txt ${robots.status === 200 ? 'OK' : 'absent'} · sitemap ${sitemap.kind === 'index' ? `index (${sitemap.entries})` : sitemap.kind === 'too-large' ? 'found (>1 MB)' : `${sitemap.entries} URLs`}`
  return { check: { id: 'crawl', label: 'Robots & sitemap', status, summary, detail }, info: { robots, sitemap } }
}
