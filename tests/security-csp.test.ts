import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluateCsp, parseCsp, cspHasFrameAncestors } from '../server/services/security-scan/csp'
import { runSecurityScan } from '../server/services/security-scan/scan'

const rules = (policy: string | null, reportOnly?: string) => evaluateCsp(policy, reportOnly).map(issue => issue.rule).sort()

test('嚴格的 nonce＋strict-dynamic 政策：只缺 base-uri 也會提示', () => {
  assert.deepEqual(rules("script-src 'nonce-abc' 'strict-dynamic' https: 'unsafe-inline'; object-src 'none'; base-uri 'none'"), [])
  assert.deepEqual(rules("script-src 'nonce-abc' 'strict-dynamic'; object-src 'none'"), ['headers.csp.base_uri'])
})

test('有 nonce／hash 時瀏覽器忽略 unsafe-inline，不誤報；沒有才報', () => {
  assert.ok(!rules("default-src 'self'; script-src 'self' 'sha256-xyz' 'unsafe-inline'; object-src 'none'; base-uri 'self'").includes('headers.csp.unsafe_inline'))
  assert.ok(rules("default-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'").includes('headers.csp.unsafe_inline'), 'default-src is the fallback for scripts')
})

test('寬鬆來源、eval、JSONP 主機、object-src 與無 script 限制', () => {
  assert.deepEqual(rules("script-src 'self' https: 'unsafe-eval' https://ajax.googleapis.com; base-uri 'self'"),
    ['headers.csp.bypass_host', 'headers.csp.object_src', 'headers.csp.unsafe_eval', 'headers.csp.wildcard_source'])
  assert.deepEqual(rules("img-src *; frame-ancestors 'none'"), ['headers.csp.base_uri', 'headers.csp.object_src', 'headers.csp.script_unrestricted'])
  assert.ok(!rules("default-src 'none'; script-src 'self'; base-uri 'none'").includes('headers.csp.object_src'), "default-src 'none' covers object-src")
})

test('只有 Report-Only：另報一筆，不算缺少；重複指令只取第一個', () => {
  assert.deepEqual(rules(null, "default-src 'self'"), ['headers.csp.report_only'])
  assert.deepEqual(rules(null), [])
  assert.deepEqual(parseCsp("script-src 'self'; script-src *").get('script-src'), ["'self'"])
  assert.equal(cspHasFrameAncestors("default-src 'self'; frame-ancestors 'none'"), true)
})

test('掃描：frame-ancestors 取代 X-Frame-Options；Report-Only 不報缺少 CSP', async () => {
  const scan = (headers: Record<string, string>) => runSecurityScan({ url: 'https://a.example/', categories: { dns: false, tls: false } }, {
    fetcher: async url => ({ status: 200, headers: { 'content-type': 'text/html', ...headers }, body: '<html></html>', elapsed: 1, finalUrl: url, redirectChain: [] }),
    lookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as any,
  } as any)
  const framed = await scan({ 'content-security-policy': "default-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'" })
  const ids = framed.findings.map(finding => finding.rule)
  assert.ok(!ids.includes('headers.frame.missing'))
  assert.ok(!ids.some(id => id.startsWith('headers.csp.')), ids.join(','))
  const reportOnly = await scan({ 'content-security-policy-report-only': "default-src 'self'" })
  assert.ok(!reportOnly.findings.some(finding => finding.rule === 'headers.csp.missing'))
  assert.ok(reportOnly.findings.some(finding => finding.rule === 'headers.csp.report_only'))
})
