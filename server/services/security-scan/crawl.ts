// P7-S1：同網域被動爬蟲（參考 OWASP ZAP baseline：先爬站，再對每個回應跑被動規則）。
// 只 GET、只同一 origin、遵守 robots.txt、跳過登出／刪除類連結與非 HTML 資源；
// 頁數、深度、併發、總時間都有上限，每一跳都經過與首頁相同的 SSRF 檢查。
import type { AuditFetchResult, AuditFetcher } from '../site-audit/audit'

export const CRAWL_MAX_PAGES = 25
export const CRAWL_DEFAULT_PAGES = 10
export const CRAWL_MAX_DEPTH = 2
export const CRAWL_CONCURRENCY = 2
export const CRAWL_DEADLINE_MS = 30_000
const MAX_BODY_CHARS = 262_144
const MAX_LINKS_PER_PAGE = 200

/** 會改變狀態或登出的路徑——就算是 GET 也不碰。 */
const UNSAFE_PATH = /(^|[/_\-.?=&])(log-?out|sign-?out|logoff|delete|remove|destroy|unsubscribe|deactivate|revoke|reset)([/_\-.?=&]|$)/i
const NON_HTML = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp|css|js|mjs|map|json|xml|txt|pdf|zip|gz|tgz|rar|7z|mp4|webm|mp3|wav|ogg|woff2?|ttf|eot|otf|csv|xlsx?|docx?|pptx?|exe|dmg|apk|iso)$/i

export interface RobotsRules { disallow: string[]; allow: string[] }

/** robots.txt：取 `User-agent: *` 與 `SealWatch` 群組（大小寫不分），支援 `*` 與結尾 `$`。 */
export function parseRobots(text: string): RobotsRules {
  const rules: RobotsRules = { disallow: [], allow: [] }
  let applies = false, sawRule = false
  for (const raw of text.slice(0, 65_536).split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim()
    const match = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line)
    if (!match) continue
    const field = match[1]!.toLowerCase(), value = match[2]!.trim()
    if (field === 'user-agent') {
      if (sawRule) { applies = false; sawRule = false }
      if (value === '*' || /sealwatch/i.test(value)) applies = true
    } else if (field === 'disallow' || field === 'allow') {
      sawRule = true
      if (applies && value) (field === 'disallow' ? rules.disallow : rules.allow).push(value.slice(0, 500))
    }
  }
  return rules
}

function robotsPattern(rule: string): RegExp {
  const anchored = rule.endsWith('$')
  const body = (anchored ? rule.slice(0, -1) : rule).split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')
  return new RegExp(`^${body}${anchored ? '$' : ''}`)
}

/** 最長相符規則勝出；同長度時 Allow 優先（Google 的解讀）。 */
export function robotsAllows(rules: RobotsRules, pathWithQuery: string): boolean {
  let best: { length: number; allow: boolean } | null = null
  for (const [list, allow] of [[rules.disallow, false], [rules.allow, true]] as const) {
    for (const rule of list) {
      if (!robotsPattern(rule).test(pathWithQuery)) continue
      if (!best || rule.length > best.length || (rule.length === best.length && allow)) best = { length: rule.length, allow }
    }
  }
  return best ? best.allow : true
}

/** 從 HTML 取同 origin 的 <a href>（去掉 #、略過 nofollow／下載／不安全路徑／非 HTML 資源）。 */
export function extractCrawlLinks(html: string, pageUrl: string, origin: string): string[] {
  const links = new Set<string>()
  const tags = html.slice(0, MAX_BODY_CHARS).match(/<a\b[^>]{0,2000}>/gi) || []
  for (const tag of tags) {
    if (links.size >= MAX_LINKS_PER_PAGE) break
    if (/\brel\s*=\s*["'][^"']*\bnofollow\b/i.test(tag) || /\bdownload\b/i.test(tag)) continue
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag)
    const value = (href?.[1] ?? href?.[2] ?? href?.[3] ?? '').trim()
    if (!value || /^(?:javascript|mailto|tel|data):/i.test(value)) continue
    let url: URL
    try { url = new URL(value.replace(/&amp;/g, '&'), pageUrl) } catch { continue }
    if (url.origin !== origin) continue
    url.hash = ''
    if (NON_HTML.test(url.pathname) || UNSAFE_PATH.test(url.pathname + url.search)) continue
    links.add(url.href)
  }
  return [...links]
}

export interface CrawledPage { url: string; depth: number; page: AuditFetchResult }
export interface CrawlResult { pages: CrawledPage[]; skipped: { robots: number; error: number; nonHtml: number }; robotsFound: boolean; timedOut: boolean }

/**
 * 從已抓好的起始頁出發做 BFS。起始頁不重抓、算在 maxPages 內。
 * `guard` 是每一跳的 SSRF 檢查（同首頁的 assertPublicDestination）。
 */
export async function crawlSameSite(start: CrawledPage, fetcher: AuditFetcher, guard: (url: URL) => Promise<void>, options: { maxPages: number; deadlineMs?: number; now?: () => number }): Promise<CrawlResult> {
  const now = options.now || Date.now
  const deadline = now() + (options.deadlineMs ?? CRAWL_DEADLINE_MS)
  const maxPages = Math.max(1, Math.min(CRAWL_MAX_PAGES, Math.floor(options.maxPages)))
  const origin = new URL(start.page.finalUrl || start.url).origin
  const result: CrawlResult = { pages: [start], skipped: { robots: 0, error: 0, nonHtml: 0 }, robotsFound: false, timedOut: false }
  if (maxPages <= 1) return result

  let robots: RobotsRules = { disallow: [], allow: [] }
  try {
    const robotsUrl = new URL('/robots.txt', origin)
    await guard(robotsUrl)
    const response = await fetcher(robotsUrl.href, 'GET')
    if (response.status >= 200 && response.status < 300 && !/html/i.test(response.headers['content-type'] || '')) {
      robots = parseRobots(String(response.body || ''))
      result.robotsFound = true
    }
  } catch { /* 沒有 robots.txt 視為全部允許 */ }

  const seen = new Set<string>([start.url, start.page.finalUrl])
  const queue: Array<{ url: string; depth: number }> = []
  const enqueue = (from: CrawledPage) => {
    if (from.depth >= CRAWL_MAX_DEPTH || !/html/i.test(from.page.headers['content-type'] || 'text/html')) return
    for (const link of extractCrawlLinks(String(from.page.body || ''), from.page.finalUrl || from.url, origin)) {
      if (seen.has(link)) continue
      seen.add(link)
      const parsed = new URL(link)
      if (!robotsAllows(robots, parsed.pathname + parsed.search)) { result.skipped.robots++; continue }
      queue.push({ url: link, depth: from.depth + 1 })
    }
  }
  enqueue(start)

  const worker = async () => {
    while (queue.length && result.pages.length < maxPages) {
      if (now() > deadline) { result.timedOut = true; return }
      const next = queue.shift()!
      try {
        const url = new URL(next.url)
        await guard(url)
        const page = await fetcher(url.href, 'GET')
        // 重新導向到別的 origin：不算這個站的頁面
        if (new URL(page.finalUrl || url.href).origin !== origin) { result.skipped.error++; continue }
        if (!/html/i.test(page.headers['content-type'] || '')) { result.skipped.nonHtml++; continue }
        if (result.pages.length >= maxPages) return
        const crawled: CrawledPage = { url: url.href, depth: next.depth, page: { ...page, body: String(page.body || '').slice(0, MAX_BODY_CHARS) } }
        result.pages.push(crawled)
        enqueue(crawled)
      } catch {
        result.skipped.error++
      }
    }
  }
  await Promise.all(Array.from({ length: CRAWL_CONCURRENCY }, worker))
  return result
}
