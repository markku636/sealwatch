import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkCrawlability, parseSitemap, robotsSitemaps } from '../server/services/site-audit/crawlability'
import { runSiteAudit, scoreChecks, type AuditFetcher, type AuditFetchResult } from '../server/services/site-audit/audit'
import { HttpCheckError } from '../server/services/monitor/checkers/http-request'

const reply = (status: number, body: string, contentType = 'text/plain'): AuditFetchResult =>
  ({ status, headers: { 'content-type': contentType }, body, elapsed: 5, finalUrl: '' })
const site = (routes: Record<string, AuditFetchResult | Error>) => {
  const seen: string[] = []
  const fetcher: AuditFetcher = async url => {
    seen.push(url)
    const hit = routes[url]
    if (hit instanceof Error) throw hit
    return hit ? { ...hit, finalUrl: url } : reply(404, 'not found')
  }
  return { fetcher, seen }
}

test('robots.txt 的 Sitemap 行與 sitemap 內容解析', () => {
  assert.deepEqual(robotsSitemaps('User-agent: *\nDisallow:\nSitemap: https://a.example/s1.xml\nsitemap:https://a.example/s2.xml\nSitemap: ftp://x/y\nSitemap: https://a.example/s1.xml'),
    ['https://a.example/s1.xml', 'https://a.example/s2.xml'])
  assert.deepEqual(parseSitemap('<?xml version="1.0"?><urlset xmlns="x"><url><loc>a</loc></url><url><loc>b</loc></url></urlset>'), { kind: 'urlset', entries: 2 })
  assert.deepEqual(parseSitemap('<sitemapindex><sitemap><loc>a</loc></sitemap></sitemapindex>'), { kind: 'index', entries: 1 })
  assert.equal(parseSitemap('<!doctype html><html></html>'), null)
})

test('健康的站：robots 宣告的 sitemap 被採用，固定只多兩個請求', async () => {
  const { fetcher, seen } = site({
    'https://a.example/robots.txt': reply(200, 'User-agent: *\nDisallow: /admin\nSitemap: https://a.example/sitemap_index.xml'),
    'https://a.example/sitemap_index.xml': reply(200, '<sitemapindex><sitemap><loc>x</loc></sitemap><sitemap><loc>y</loc></sitemap></sitemapindex>', 'application/xml'),
  })
  const { check, info } = await checkCrawlability('https://a.example/blog/post?id=1', fetcher)
  assert.equal(check.status, 'pass')
  assert.equal(check.summary, 'robots.txt OK · sitemap index (2)')
  assert.deepEqual(seen, ['https://a.example/robots.txt', 'https://a.example/sitemap_index.xml'])
  assert.equal(info.sitemap.kind, 'index')
  assert.equal(info.robots.disallowsPage, false)
})

test('robots.txt 擋住本頁是 fail；沒有 sitemap 是 warn', async () => {
  const { fetcher } = site({ 'https://a.example/robots.txt': reply(200, 'User-agent: *\nDisallow: /\n') })
  const { check } = await checkCrawlability('https://a.example/', fetcher)
  assert.equal(check.status, 'fail')
  assert.match(check.summary, /robots\.txt blocks this page · no sitemap/)
})

test('SPA 軟 404、robots 5xx、sitemap 不是 XML 都是 warn；沒有 robots.txt 不算問題', async () => {
  const spa = site({
    'https://a.example/robots.txt': reply(200, '<!doctype html><html><body>app</body></html>', 'text/html'),
    'https://a.example/sitemap.xml': reply(200, '<!doctype html><html></html>', 'text/html'),
  })
  const soft = await checkCrawlability('https://a.example/', spa.fetcher)
  assert.equal(soft.check.status, 'warn')
  assert.match(soft.check.summary, /robots\.txt returns HTML · sitemap is not XML/)

  const down = site({ 'https://a.example/robots.txt': reply(503, 'busy'), 'https://a.example/sitemap.xml': reply(200, '<urlset><url><loc>a</loc></url></urlset>') })
  assert.match((await checkCrawlability('https://a.example/', down.fetcher)).check.summary, /robots\.txt HTTP 503/)

  const noRobots = site({ 'https://a.example/sitemap.xml': reply(200, '<urlset><url><loc>a</loc></url></urlset>') })
  const ok = await checkCrawlability('https://a.example/', noRobots.fetcher)
  assert.equal(ok.check.status, 'pass')
  assert.equal(ok.check.summary, 'robots.txt absent · sitemap 1 URLs')
})

test('超過 1 MB 的 sitemap 視為存在；連不上算 warn', async () => {
  const big = site({ 'https://a.example/sitemap.xml': new HttpCheckError('RESPONSE_TOO_LARGE') })
  const result = await checkCrawlability('https://a.example/', big.fetcher)
  assert.equal(result.check.status, 'pass')
  assert.equal(result.info.sitemap.kind, 'too-large')
  const broken = site({ 'https://a.example/robots.txt': new HttpCheckError('TIMEOUT'), 'https://a.example/sitemap.xml': new HttpCheckError('TIMEOUT') })
  const failed = await checkCrawlability('https://a.example/', broken.fetcher)
  assert.equal(failed.check.status, 'warn')
  assert.match(failed.check.detail!.join('\n'), /TIMEOUT/)
})

test('runSiteAudit：crawl 檢查可關閉、不影響總分', async () => {
  const fetcher: AuditFetcher = async url => url.endsWith('/robots.txt')
    ? { ...reply(200, 'User-agent: *\nDisallow: /'), finalUrl: url }
    : { ...reply(200, '<html lang="en"><head><title>t</title></head></html>', 'text/html'), finalUrl: url }
  const lookupFn = (async () => [{ address: '93.184.216.34', family: 4 }]) as any
  const on = await runSiteAudit({ url: 'http://a.example/', checks: { links: false } }, { fetcher, lookupFn })
  const crawl = on.checks.find(check => check.id === 'crawl')!
  assert.equal(crawl.status, 'fail')
  assert.equal(on.crawlability?.robots.disallowsPage, true)
  assert.equal(on.score, scoreChecks(on.checks.filter(check => check.id !== 'crawl')).score)
  const off = await runSiteAudit({ url: 'http://a.example/', checks: { links: false, crawl: false } }, { fetcher, lookupFn })
  assert.equal(off.checks.find(check => check.id === 'crawl')!.status, 'skip')
  assert.equal(off.crawlability, undefined)
})
