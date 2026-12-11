import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { lookup, resolveMx, resolveTxt } from 'node:dns/promises'
import type { AuditFetchResult } from '../server/services/site-audit/audit'
import { runSecurityScan } from '../server/services/security-scan/scan'
import { evaluateHttpUpgrade, httpUpgradeProbeUrl, type HttpUpgradeProber } from '../server/services/security-scan/http-upgrade'
import { HttpCheckError } from '../server/services/monitor/checkers/http-request'

const secureHeaders = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
  'content-security-policy': "default-src 'self'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=()',
}
const fakeLookup = (async () => [{ address: '93.184.216.34', family: 4 }]) as unknown as typeof lookup
const noTxt = (async () => { throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' }) }) as unknown as typeof resolveTxt
const noMx = (async () => []) as unknown as typeof resolveMx
const noLegacyTls = async () => ({ legacy: false, errors: [] })
const page = (): AuditFetchResult => ({ status: 200, headers: { ...secureHeaders }, body: '<html></html>', elapsed: 5, finalUrl: 'https://example.com/', tlsInfo: null, redirectChain: [] })

function scan(url: string, httpUpgradeProber: HttpUpgradeProber | undefined, extra: { lookupFn?: typeof lookup } = {}) {
  return runSecurityScan({ url }, {
    fetcher: async () => page(), lookupFn: extra.lookupFn || fakeLookup, resolveTxtFn: noTxt, resolveMxFn: noMx, tlsProber: noLegacyTls,
    ...(httpUpgradeProber ? { httpUpgradeProber } : {}),
  })
}

test('httpUpgradeProbeUrl：同 host、同 path，去掉帳密與 hash；自訂埠或 http 目標不探測', () => {
  assert.equal(httpUpgradeProbeUrl(new URL('https://example.com/a/b?x=1#h'))?.href, 'http://example.com/a/b?x=1')
  assert.equal(httpUpgradeProbeUrl(new URL('https://u:p@example.com/'))?.href, 'http://example.com/')
  assert.equal(httpUpgradeProbeUrl(new URL('https://example.com:8443/')), null)
  assert.equal(httpUpgradeProbeUrl(new URL('http://example.com/')), null)
})

test('evaluateHttpUpgrade：301／302／307／308 到同站 https 才算升級', () => {
  const probeUrl = new URL('http://example.com/')
  for (const status of [301, 302, 307, 308]) assert.equal(evaluateHttpUpgrade({ status, location: 'https://example.com/' }, probeUrl).upgraded, true, String(status))
  assert.equal(evaluateHttpUpgrade({ status: 301, location: '/login' }, probeUrl).upgraded, false, '相對路徑仍在 http')
  assert.equal(evaluateHttpUpgrade({ status: 301, location: 'http://example.com/x' }, probeUrl).upgraded, false)
  assert.equal(evaluateHttpUpgrade({ status: 301, location: 'https://evil.test/' }, probeUrl).upgraded, false, '別的 host')
  assert.equal(evaluateHttpUpgrade({ status: 301, location: 'https://www.example.com/' }, probeUrl).upgraded, true, 'www 差異可接受')
  assert.equal(evaluateHttpUpgrade({ status: 303, location: 'https://example.com/' }, probeUrl).upgraded, false)
  assert.equal(evaluateHttpUpgrade({ status: 301 }, probeUrl).upgraded, false, '沒有 Location')
  assert.equal(evaluateHttpUpgrade({ status: 200 }, probeUrl).servedInClear, true)
  assert.equal(evaluateHttpUpgrade({ status: 404 }, probeUrl).servedInClear, false)
  assert.equal(evaluateHttpUpgrade({ status: 503 }, probeUrl).inconclusive, true)
})

// 本機 http 伺服器：三種行為。prober 用 node:http 直連（真正的 prober 會被 strictPrivate 擋掉 loopback）。
async function withServer<T>(handler: http.RequestListener, run: (port: number) => Promise<T>): Promise<T> {
  const server = http.createServer(handler)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try { return await run((server.address() as AddressInfo).port) } finally { server.close() }
}
const localProber = (port: number, seen: string[] = []): HttpUpgradeProber => url => new Promise((resolve, reject) => {
  const target = new URL(url)
  seen.push(`${target.hostname}${target.pathname}${target.search}`)
  const request = http.request({ host: '127.0.0.1', port, path: target.pathname + target.search, method: 'GET', timeout: 1000 }, response => {
    response.resume()
    resolve({ status: response.statusCode || 0, ...(response.headers.location ? { location: String(response.headers.location) } : {}) })
  })
  request.on('error', () => reject(new HttpCheckError('NETWORK_ERROR')))
  request.on('timeout', () => request.destroy())
  request.end()
})

test('本機 http 伺服器：301→https 同站 → 不報', async () => {
  const seen: string[] = []
  await withServer((_req, res) => { res.writeHead(301, { location: 'https://example.com/' }); res.end() }, async port => {
    const report = await scan('https://example.com/', localProber(port, seen))
    assert.ok(!report.findings.some(f => f.rule.startsWith('redirect.http_')))
    assert.deepEqual(seen, ['example.com/'], '只多一個請求，打到同 host、同 path')
    assert.ok(!report.warnings.some(w => w.startsWith('HTTP_UPGRADE_PROBE_FAILED')))
  })
})

test('本機 http 伺服器：回 200 明文 → not_upgraded(low) ＋ served_in_clear(medium)', async () => {
  await withServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html>hi</html>') }, async port => {
    const report = await scan('https://example.com/', localProber(port))
    assert.equal(report.findings.find(f => f.rule === 'redirect.http_not_upgraded')?.severity, 'low')
    const clear = report.findings.find(f => f.rule === 'redirect.http_served_in_clear')
    assert.equal(clear?.severity, 'medium')
    assert.equal(clear?.evidence.status, 200)
    assert.equal(clear?.location.url, 'http://example.com/')
  })
})

test('本機 http 伺服器：轉到 http 或 404 → 只報 not_upgraded(low)', async () => {
  await withServer((_req, res) => { res.writeHead(302, { location: 'http://example.com/home' }); res.end() }, async port => {
    const report = await scan('https://example.com/', localProber(port))
    assert.equal(report.findings.find(f => f.rule === 'redirect.http_not_upgraded')?.severity, 'low')
    assert.ok(!report.findings.some(f => f.rule === 'redirect.http_served_in_clear'))
  })
  await withServer((_req, res) => { res.writeHead(404); res.end() }, async port => {
    const report = await scan('https://example.com/', localProber(port))
    assert.ok(report.findings.some(f => f.rule === 'redirect.http_not_upgraded'))
    assert.ok(!report.findings.some(f => f.rule === 'redirect.http_served_in_clear'))
  })
})

test('連不上 80 埠或 5xx：不產生 finding，只記 warning', async () => {
  const closed = await new Promise<number>(resolve => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => resolve(p)) }) })
  const refused = await scan('https://example.com/', localProber(closed))
  assert.ok(!refused.findings.some(f => f.rule.startsWith('redirect.http_')))
  assert.ok(refused.warnings.some(w => w === 'HTTP_UPGRADE_PROBE_FAILED: NETWORK_ERROR'))

  await withServer((_req, res) => { res.writeHead(503); res.end() }, async port => {
    const report = await scan('https://example.com/', localProber(port))
    assert.ok(!report.findings.some(f => f.rule.startsWith('redirect.http_')))
    assert.ok(report.warnings.some(w => w === 'HTTP_UPGRADE_PROBE_FAILED: HTTP 503'))
  })
})

test('只在目標是 https 時探測；redirect 類別關閉時也不探測', async () => {
  let calls = 0
  const prober: HttpUpgradeProber = async () => { calls++; return { status: 200 } }
  await scan('http://example.com/', prober)
  assert.equal(calls, 0)
  await scan('https://example.com:8443/', prober)
  assert.equal(calls, 0)
  await runSecurityScan({ url: 'https://example.com/', categories: { redirect: false } }, {
    fetcher: async () => page(), lookupFn: fakeLookup, resolveTxtFn: noTxt, resolveMxFn: noMx, tlsProber: noLegacyTls, httpUpgradeProber: prober,
  })
  assert.equal(calls, 0)
  await scan('https://example.com/', prober)
  assert.equal(calls, 1)
})

test('SSRF：http 版本解析到私網位址時不送請求，只記 warning', async () => {
  let calls = 0
  let lookups = 0
  // 第一次（目標檢查）給公開位址，第二次（http 版本）給私網位址
  const flip = (async () => [{ address: ++lookups === 1 ? '93.184.216.34' : '10.0.0.5', family: 4 }]) as unknown as typeof lookup
  const report = await scan('https://example.com/', async () => { calls++; return { status: 200 } }, { lookupFn: flip })
  assert.equal(calls, 0)
  assert.ok(!report.findings.some(f => f.rule.startsWith('redirect.http_')))
  assert.ok(report.warnings.some(w => w === 'HTTP_UPGRADE_PROBE_FAILED: DESTINATION_DENIED'))
})
