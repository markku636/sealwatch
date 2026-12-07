import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runSecurityScan, sameOriginHeaders } from '../server/services/security-scan/scan'

test('登入標頭只附加在同 origin', () => {
  const headersFor = sameOriginHeaders('https://shop.example', { cookie: 'sid=1' })
  assert.deepEqual(headersFor(new URL('https://shop.example/account')), { cookie: 'sid=1' })
  assert.deepEqual(headersFor(new URL('https://cdn.shop.example/x.js')), {}, 'subdomains are other origins')
  assert.deepEqual(headersFor(new URL('http://shop.example/')), {}, 'scheme downgrade is another origin')
})

test('登入後掃描：每個同 origin 請求都帶憑證、報告標記 authenticated 但不含憑證', async () => {
  const seen: Array<[string, Record<string, string> | undefined]> = []
  const html = '<html><body><a href="/account">a</a><a href="https://other.example/">x</a></body></html>'
  const report = await runSecurityScan({ url: 'https://shop.example/', categories: { dns: false, tls: false }, crawl: { maxPages: 3 }, auth: { header: 'cookie', value: 'sid=TOPSECRET' } }, {
    fetcher: (async (url: string, _method: string, headers?: Record<string, string>) => {
      seen.push([url, headers])
      return { status: 200, headers: { 'content-type': url.endsWith('robots.txt') ? 'text/plain' : 'text/html' }, body: url.endsWith('robots.txt') ? '' : html, elapsed: 1, finalUrl: url, redirectChain: [] }
    }) as any,
    lookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as any,
  } as any)
  assert.ok(seen.length >= 2)
  for (const [url, headers] of seen) assert.deepEqual(headers, { cookie: 'sid=TOPSECRET' }, url)
  assert.ok(!seen.some(([url]) => url.startsWith('https://other.example')), 'the crawler stays on the origin')
  assert.equal(report.authenticated, true)
  assert.ok(!JSON.stringify(report).includes('TOPSECRET'), 'the credential never appears in the report')
  const anonymous = await runSecurityScan({ url: 'https://shop.example/', categories: { dns: false, tls: false } }, {
    fetcher: (async (url: string, _m: string, headers?: unknown) => { assert.equal(headers, undefined); return { status: 200, headers: {}, body: '', elapsed: 1, finalUrl: url, redirectChain: [] } }) as any,
    lookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as any,
  } as any)
  assert.equal(anonymous.authenticated, undefined)
})
