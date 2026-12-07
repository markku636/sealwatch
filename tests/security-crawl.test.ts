import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AuditFetchResult } from '../server/services/site-audit/audit'
import { parseRobots, robotsAllows, extractCrawlLinks, crawlSameSite } from '../server/services/security-scan/crawl'
import { runSecurityScan } from '../server/services/security-scan/scan'
import { lookup, resolveTxt } from 'node:dns/promises'

const secure = { 'content-type': 'text/html; charset=utf-8', 'strict-transport-security': 'max-age=31536000', 'content-security-policy': "default-src 'self'",
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=()' }
const html = (body: string) => `<html lang="en"><head><title>t</title></head><body>${body}</body></html>`
const page = (url: string, body: string, headers: Record<string, string> = secure, status = 200): AuditFetchResult =>
  ({ status, headers, body, elapsed: 5, finalUrl: url, tlsInfo: null, redirectChain: [] })

test('robots.txt parsing follows the longest matching rule for * and SealWatch', () => {
  const rules = parseRobots('User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin\nDisallow: /*.php$\nAllow: /admin/public\n# comment\n')
  assert.deepEqual(rules, { disallow: ['/admin', '/*.php$'], allow: ['/admin/public'] })
  assert.equal(robotsAllows(rules, '/admin/users'), false)
  assert.equal(robotsAllows(rules, '/admin/public/x'), true, 'longer Allow wins')
  assert.equal(robotsAllows(rules, '/index.php'), false)
  assert.equal(robotsAllows(rules, '/index.php?x=1'), true, '$ anchors the end')
  assert.equal(robotsAllows(rules, '/blog'), true)
  assert.deepEqual(parseRobots('User-agent: SealWatch\nDisallow: /private\n').disallow, ['/private'])
})

test('link extraction keeps same-origin pages and skips unsafe or non-HTML links', () => {
  const links = extractCrawlLinks(`
    <a href="/about">a</a><a href='/contact#form'>c</a><a href=/pricing>p</a>
    <a href="https://other.example/x">x</a><a href="/logout">out</a><a href="/account/delete?id=3">d</a>
    <a href="/files/report.pdf">pdf</a><a href="/style.css">css</a><a href="mailto:a@b.c">m</a><a href="javascript:void(0)">j</a>
    <a rel="nofollow" href="/tracked">n</a><a href="/about">dup</a><a href="/search?q=1&amp;page=2">s</a>`, 'https://example.com/', 'https://example.com')
  assert.deepEqual(links, ['https://example.com/about', 'https://example.com/contact', 'https://example.com/pricing', 'https://example.com/search?q=1&page=2'])
})

test('crawl respects page limit, depth, robots and cross-origin redirects', async () => {
  const site: Record<string, AuditFetchResult> = {
    'https://example.com/robots.txt': page('https://example.com/robots.txt', 'User-agent: *\nDisallow: /private', { 'content-type': 'text/plain' }),
    'https://example.com/a': page('https://example.com/a', html('<a href="/a/deep">deep</a>')),
    'https://example.com/b': page('https://example.com/b', html('')),
    'https://example.com/a/deep': page('https://example.com/a/deep', html('<a href="/a/deeper">deeper</a>')),
    'https://example.com/a/deeper': page('https://example.com/a/deeper', html('')),
    'https://example.com/out': page('https://elsewhere.example/', html('')),
    'https://example.com/img': page('https://example.com/img', 'binary', { 'content-type': 'image/png' }),
  }
  const fetched: string[] = []
  const fetcher = async (url: string) => { fetched.push(url); const hit = site[url]; if (!hit) throw new Error('404'); return hit }
  const start = { url: 'https://example.com/', depth: 0, page: page('https://example.com/', html('<a href="/a">a</a><a href="/b">b</a><a href="/private/x">p</a><a href="/out">o</a><a href="/img">i</a><a href="/missing">m</a>')) }
  const result = await crawlSameSite(start, fetcher as any, async () => {}, { maxPages: 25 })
  const urls = result.pages.map(p => p.url)
  assert.deepEqual(urls.sort(), ['https://example.com/', 'https://example.com/a', 'https://example.com/a/deep', 'https://example.com/b'].sort())
  assert.ok(!fetched.includes('https://example.com/a/deeper'), 'depth limit 2')
  assert.ok(!fetched.includes('https://example.com/private/x'), 'robots disallow is not fetched')
  assert.equal(result.robotsFound, true)
  assert.deepEqual(result.skipped, { robots: 1, error: 2, nonHtml: 1 })
  const limited = await crawlSameSite(start, fetcher as any, async () => {}, { maxPages: 2 })
  assert.equal(limited.pages.length, 2)
  // 每一跳都經過 SSRF 檢查；檢查失敗的頁面不抓
  const denied = await crawlSameSite(start, fetcher as any, async url => { if (url.pathname === '/a') throw new Error('DESTINATION_DENIED') }, { maxPages: 25 })
  assert.ok(!denied.pages.some(p => p.url === 'https://example.com/a'))
})

test('security scan with crawl merges findings across pages', async () => {
  const insecureCookie = { ...secure, 'set-cookie': 'sid=1; Path=/' }
  const site: Record<string, AuditFetchResult> = {
    'https://example.com/': page('https://example.com/', html('<a href="/login">l</a><a href="/shop">s</a><a href="/plain">p</a>')),
    'https://example.com/login': page('https://example.com/login', html('<form><input type="password"></form>'), insecureCookie),
    'https://example.com/shop': page('https://example.com/shop', html('<script src="http://cdn.example.net/x.js"></script>'), insecureCookie),
    'https://example.com/plain': page('https://example.com/plain', html(''), { 'content-type': 'text/html' }),
  }
  const fetcher = async (url: string) => { const hit = site[url]; if (!hit) throw new Error('404'); return hit }
  const deps = { fetcher: fetcher as any, lookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as unknown as typeof lookup,
    resolveTxtFn: (async () => { throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' }) }) as unknown as typeof resolveTxt,
    tlsProber: async () => ({ legacy: false, errors: [] }) as any }
  const single = await runSecurityScan({ url: 'https://example.com/', categories: { dns: false, tls: true } }, deps)
  assert.equal(single.crawl, undefined)
  const crawled = await runSecurityScan({ url: 'https://example.com/', categories: { dns: false }, crawl: { maxPages: 10 } }, deps)
  assert.equal(crawled.crawl!.pagesCrawled, 4)
  assert.equal(crawled.crawl!.pages.find(p => p.url === 'https://example.com/')!.findings, null)
  const rules = crawled.findings.map(f => f.rule)
  assert.ok(rules.includes('tls.mixed_content.active'), 'mixed content found on a sub page')
  const cookie = crawled.findings.filter(f => f.rule.startsWith('cookies.'))
  assert.ok(cookie.length > 0)
  for (const finding of cookie) assert.equal(finding.evidence.affectedPages, 2, `${finding.rule} merged across /login and /shop`)
  assert.match(String(cookie[0]!.evidence.pageSamples), /\/login/)
  assert.ok(crawled.findings.filter(f => f.rule === cookie[0]!.rule).length === 1, 'one finding per rule')
  assert.ok(crawled.score <= single.score)
})

test('password field on an http page is a high finding', async () => {
  const fetcher = async () => page('http://example.com/', html('<input type="password" name="p">'), { 'content-type': 'text/html' })
  const report = await runSecurityScan({ url: 'http://example.com/', categories: { dns: false } }, { fetcher: fetcher as any,
    lookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as unknown as typeof lookup })
  const finding = report.findings.find(f => f.rule === 'forms.password.insecure_transport')
  assert.equal(finding?.severity, 'high')
})
