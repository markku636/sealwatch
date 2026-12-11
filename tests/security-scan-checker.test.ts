import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkSecurityScan, redactSecurityReport } from '../server/services/monitor/checkers/security-scan-checker'
import type { SecurityScanReport } from '../shared/types/security-scan'

function report(score: number): SecurityScanReport {
  return {
    url: 'https://example.com', finalUrl: 'https://example.com/', host: 'example.com',
    profile: 'passive', checkedAt: new Date().toISOString(), durationMs: 100,
    score, grade: score >= 90 ? 'A' : 'C', riskLevel: score >= 90 ? 'none' : 'medium',
    findings: score >= 90 ? [] : [{
      key: 'headers.csp.missing|https://example.com/|', rule: 'headers.csp.missing',
      category: 'headers', severity: 'medium', title: '缺少 CSP', detail: '沒有 CSP',
      recommendation: '加 CSP', location: { url: 'https://example.com/' },
      evidence: {}, cwe: [], refs: [], tags: [],
    }],
    fingerprint: { status: 200, title: 'Demo', server: null, technologies: [], finalUrl: 'https://example.com/', redirects: 0 },
    warnings: [], limits: { maxProbes: 6, probesUsed: 0, maxFindings: 100 },
  }
}

test('security-scan checker maps score to UP and stores it as ping', async () => {
  const result = await checkSecurityScan(
    { url: 'https://example.com', body: JSON.stringify({ minScore: 60 }) },
    Date.now(), undefined, { scan: async () => report(80) },
  )
  assert.equal(result.status, 1)
  assert.equal(result.ping, 80)
  assert.equal(result.code, 'SCAN_OK')
  assert.match(result.msg, /80\/100/)
  assert.match(result.msg, /top: 缺少 CSP/)
})

test('security-scan checker fails below threshold', async () => {
  const result = await checkSecurityScan(
    { url: 'https://example.com', body: JSON.stringify({ minScore: 60 }) },
    Date.now(), undefined, { scan: async () => report(20) },
  )
  assert.equal(result.status, 0)
  assert.equal(result.ping, 20)
  assert.equal(result.code, 'SCAN_LOW')
})

test('redaction strips credentials, query strings and linked URLs', () => {
  const original = report(50)
  original.url = 'https://user:secret@example.com/path?token=abc'
  original.finalUrl = 'https://example.com/final?key=xyz#frag'
  original.findings[0]!.detail = '導向 https://user:pw@example.com/next?token=abc'
  original.findings[0]!.location.url = 'https://example.com/page?sig=abc'
  original.warnings.push('FETCH https://example.com/x?token=abc')
  const clean = redactSecurityReport(original)
  assert.equal(clean.url, 'https://example.com/path')
  assert.equal(clean.finalUrl, 'https://example.com/final')
  assert.equal(clean.findings[0]!.detail, '導向 https://example.com/next')
  assert.equal(clean.findings[0]!.location.url, 'https://example.com/page')
  assert.ok(!clean.warnings[0]!.includes('token=abc'))
})

test('scheduled checks save redacted reports but trials do not', async () => {
  const saved: any[] = []
  const deps = { scan: async () => report(88), saveReport: async (id: number, r: SecurityScanReport) => { saved.push({ id, r }) } }
  await checkSecurityScan({ id: 9, url: 'https://example.com' }, Date.now(), undefined, deps)
  assert.equal(saved.length, 1)
  await checkSecurityScan({ id: 9, url: 'https://example.com', includeTrialResponse: true }, Date.now(), undefined, deps)
  assert.equal(saved.length, 1)
})

test('bad config and missing URL return CONFIG_ERROR', async () => {
  const bad = await checkSecurityScan({ url: 'https://example.com', body: '{oops' }, Date.now(), undefined, { scan: async () => report(90) })
  assert.equal(bad.code, 'CONFIG_ERROR')
  const missing = await checkSecurityScan({}, Date.now(), undefined, { scan: async () => report(90) })
  assert.equal(missing.code, 'CONFIG_ERROR')
})

test('P7-S2/S7: failOn blocks only unaccepted findings at or above the threshold', async () => {
  const withHigh = () => {
    const base = report(80)
    base.findings.push({ ...base.findings[0]!, key: 'tls.legacy|', rule: 'tls.legacy', category: 'tls', severity: 'high', title: 'Legacy TLS' })
    return base
  }
  const run = (config: object) => checkSecurityScan({ url: 'https://example.com', body: JSON.stringify(config) }, Date.now(), undefined, { scan: async () => withHigh() })
  const blocked = await run({ minScore: 60, failOn: 'high' })
  assert.equal(blocked.status, 0)
  assert.equal(blocked.code, 'SCAN_BLOCKING_FINDINGS')
  assert.match(blocked.msg, /1 blocking ≥ high/)
  const accepted = await run({ minScore: 60, failOn: 'high', ignoreRules: ['tls.legacy'] })
  assert.equal(accepted.status, 1)
  assert.match(accepted.msg, /1 accepted · top: 缺少 CSP/, 'top skips the accepted finding')
  assert.equal((await run({ minScore: 60, failOn: 'critical' })).status, 1)
  assert.equal((await run({ minScore: 60 })).status, 1, 'no failOn: score only, as before')
  const lowScore = await checkSecurityScan({ url: 'https://example.com', body: JSON.stringify({ minScore: 90, failOn: 'critical' }) }, Date.now(), undefined, { scan: async () => withHigh() })
  assert.equal(lowScore.code, 'SCAN_LOW', 'score threshold still applies')
  const bad = await run({ failOn: 'severe' })
  assert.equal(bad.code, 'CONFIG_ERROR')
})

test('P7-S11: alertOnNew turns a new high/critical finding into DOWN, even with a passing score', async () => {
  const csp = report(80).findings[0]!
  const legacy = { ...csp, key: 'tls.legacy|', rule: 'tls.legacy', category: 'tls' as const, severity: 'high' as const, title: 'Legacy TLS' }
  const current = () => { const r = report(80); r.findings.push(legacy); return r }
  const run = (config: object, previous: any, id = 7) => checkSecurityScan({ id, url: 'https://example.com', body: JSON.stringify(config) }, Date.now(), undefined,
    { scan: async () => current(), loadPrevious: async () => previous, saveReport: async () => {} })
  const fresh = await run({ minScore: 60, alertOnNew: true }, { findings: [csp] })
  assert.equal(fresh.status, 0)
  assert.equal(fresh.code, 'SCAN_NEW_SEVERE')
  assert.match(fresh.msg, /new high: Legacy TLS/)
  assert.equal((await run({ minScore: 60, alertOnNew: true }, { findings: [csp, legacy] })).status, 1, 'already known: no alert')
  assert.equal((await run({ minScore: 60, alertOnNew: true }, null)).status, 1, 'first report is the baseline')
  assert.equal((await run({ minScore: 60 }, { findings: [csp] })).status, 1, 'off by default')
  assert.equal((await run({ minScore: 60, alertOnNew: true, ignoreRules: ['tls.legacy'] }, { findings: [csp] })).status, 1, 'accepted risks do not alert')
  const escalated = await run({ minScore: 60, alertOnNew: true }, { findings: [csp, { ...legacy, severity: 'medium' }] })
  assert.equal(escalated.code, 'SCAN_NEW_SEVERE', 'medium → high counts as new severe')
  let loaded = false, saved = false, order: string[] = []
  await checkSecurityScan({ id: 7, url: 'https://example.com', body: JSON.stringify({ alertOnNew: true }) }, Date.now(), undefined,
    { scan: async () => current(), loadPrevious: async () => { loaded = true; order.push('load'); return null }, saveReport: async () => { saved = true; order.push('save') } })
  assert.deepEqual(order, ['load', 'save'], 'previous is read before the new report is saved')
  assert.ok(loaded && saved)
})

test('排程掃描可帶同網域爬蟲（最多 10 頁）', async () => {
  let seen: any
  await checkSecurityScan({ url: 'https://example.com', body: JSON.stringify({ minScore: 60, crawl: { maxPages: 5 } }) }, Date.now(), undefined,
    { scan: async input => { seen = input; return report(95) } })
  assert.deepEqual(seen.crawl, { maxPages: 5 })
  const tooMany = await checkSecurityScan({ url: 'https://example.com', body: JSON.stringify({ crawl: { maxPages: 11 } }) }, Date.now(), undefined, { scan: async () => report(95) })
  assert.equal(tooMany.code, 'CONFIG_ERROR', 'scheduled crawls are capped at 10 pages')
  await checkSecurityScan({ url: 'https://example.com', body: JSON.stringify({ minScore: 60 }) }, Date.now(), undefined, { scan: async input => { seen = input; return report(95) } })
  assert.equal(seen.crawl, undefined, 'no crawl unless configured')
})

test('I1: report save / finding sync failures are logged and surfaced in the heartbeat message', async (t) => {
  const warnings: unknown[][] = []
  t.mock.method(console, 'warn', (...args: unknown[]) => { warnings.push(args) })
  const result = await checkSecurityScan(
    { id: 9, workspaceId: 1, environmentId: 1, url: 'https://example.com', body: JSON.stringify({ minScore: 60 }) },
    Date.now(), undefined,
    {
      scan: async () => report(88),
      saveReport: async () => { throw new Error('relation "visual_check_artifacts" does not exist') },
      syncFindings: async () => { throw new Error('relation "security_finding_states" does not exist') },
      loadTriaged: async () => new Set(),
    },
  )
  assert.equal(result.status, 1, 'persistence failure does not change the verdict')
  assert.equal(result.code, 'SCAN_OK')
  assert.match(result.msg, /report not saved/)
  assert.match(result.msg, /findings not synced/)
  assert.ok(warnings.some(args => args[0] === '[security-scan] report save failed' && (args[1] as any)?.monitorId === 9))
  assert.ok(warnings.some(args => args[0] === '[security-scan] finding sync failed'))
})

test('I1: successful persistence adds no note to the message', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const result = await checkSecurityScan(
    { id: 9, workspaceId: 1, environmentId: 1, url: 'https://example.com' }, Date.now(), undefined,
    { scan: async () => report(88), saveReport: async () => {}, syncFindings: async () => {}, loadTriaged: async () => new Set() },
  )
  assert.doesNotMatch(result.msg, /not saved|not synced/)
  assert.equal(warn.mock.callCount(), 0)
})
