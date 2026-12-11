import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkSiteAudit, checkSiteCompare, redactAuditReport, siteCompareConfigSchema } from '../server/services/monitor/checkers/site-audit-checker'
import { runSiteAudit, type AuditReport } from '../server/services/site-audit/audit'

function report(score: number): AuditReport {
  return {
    url: 'https://example.com', finalUrl: 'https://example.com/', checkedAt: new Date().toISOString(),
    durationMs: 100, score, grade: score >= 90 ? 'A' : score >= 75 ? 'B' : 'C',
    checks: [
      { id: 'http', label: '', status: score >= 60 ? 'pass' : 'fail', summary: '' },
      { id: 'tls', label: '', status: 'pass', summary: '' },
    ],
  }
}

test('site-audit checker maps score to UP and stores it as ping', async () => {
  const result = await checkSiteAudit(
    { url: 'https://example.com', body: JSON.stringify({ minScore: 60 }) },
    Date.now(), undefined, { audit: async () => report(80) },
  )
  assert.equal(result.status, 1)
  assert.equal(result.ping, 80)
  assert.equal(result.code, 'AUDIT_OK')
  assert.match(result.msg, /80\/100/)
})

test('site-audit checker fails below threshold and lists failed checks', async () => {
  const result = await checkSiteAudit(
    { url: 'https://example.com', body: JSON.stringify({ minScore: 60 }) },
    Date.now(), undefined, { audit: async () => report(20) },
  )
  assert.equal(result.status, 0)
  assert.equal(result.ping, 20)
  assert.equal(result.code, 'AUDIT_LOW')
  assert.match(result.msg, /fail: http/)
})

test('report redaction strips credentials, query strings and linked URLs', () => {
  const original = report(90)
  original.url = 'https://user:secret@example.com/path?token=abc'
  original.finalUrl = 'https://example.com/final?key=xyz#frag'
  original.checks[0]!.detail = ['重新導向至 https://user:pw@example.com/next?token=abc', '缺少 HSTS']
  const clean = redactAuditReport(original)
  assert.equal(clean.url, 'https://example.com/path')
  assert.equal(clean.finalUrl, 'https://example.com/final')
  assert.equal(clean.checks[0]!.detail?.[0], '重新導向至 https://example.com/next')
  assert.equal(clean.checks[0]!.detail?.[1], '缺少 HSTS')
})

test('scheduled checks save redacted reports but trials do not', async () => {
  const saved: any[] = []
  const deps = { audit: async () => report(88), saveReport: async (id: number, r: AuditReport) => { saved.push({ id, r }) } }
  await checkSiteAudit({ id: 9, url: 'https://example.com' }, Date.now(), undefined, deps)
  assert.equal(saved.length, 1)
  assert.equal(saved[0].id, 9)
  await checkSiteAudit({ id: 9, url: 'https://example.com', includeTrialResponse: true }, Date.now(), undefined, deps)
  assert.equal(saved.length, 1)
})

test('site-audit config in body can override the monitor URL and reject bad config', async () => {
  let seen = ''
  const result = await checkSiteAudit(
    { url: 'https://ignored.example', body: JSON.stringify({ url: 'https://used.example', minScore: 10 }) },
    Date.now(), undefined, { audit: async input => { seen = input.url; return report(90) } },
  )
  assert.equal(seen, 'https://used.example')
  assert.equal(result.status, 1)
  const bad = await checkSiteAudit({ url: 'https://example.com', body: '{oops' }, Date.now())
  assert.equal(bad.code, 'CONFIG_ERROR')
  assert.equal(typeof runSiteAudit, 'function')
})

function compareReport(score: number, url: string, failedIds: string[] = []): AuditReport {
  const base = report(score)
  // 報告內文刻意帶 query token，用來驗證只有心跳 msg 與保存的摘要被去敏感。
  const summary = `details https://audit.example/path?token=SECRET_TOKEN`
  return {
    ...base,
    url, finalUrl: url,
    checks: [
      { ...base.checks[0]!, summary, detail: [summary] },
      { ...base.checks[1]!, summary },
      { id: 'headers', label: '', status: failedIds.includes('headers') ? 'fail' : 'pass', summary },
    ],
  }
}

test('site-compare runs A then B in order and stores the lower score in ping', async () => {
  const seen: string[] = []
  const result = await checkSiteCompare(
    { id: 10, body: { urlA: 'https://a.example/', urlB: 'https://b.example/page', minScore: 50 } },
    Date.now(), undefined,
    {
      audit: async ({ url }) => { seen.push(url); return compareReport(url.startsWith('https://a') ? 92 : 65, url) },
      saveCompareReport: async () => {},
    },
  )
  assert.deepEqual(seen, ['https://a.example/', 'https://b.example/page'])
  assert.equal(result.status, 1)
  assert.equal(result.code, 'COMPARE_OK')
  assert.equal(result.ping, 65)
  assert.match(result.msg, /A 92\/B 65 · Δ27/)
})

test('site-compare reports a low score without leaking URLs or tokens', async () => {
  const result = await checkSiteCompare(
    { body: { urlA: 'https://a.example/?token=SECRET_A', urlB: 'https://b.example/path?key=SECRET_B', minScore: 80 } },
    Date.now(), undefined,
    { audit: async ({ url }) => compareReport(url.startsWith('https://a') ? 91 : 42, url) },
  )
  assert.equal(result.status, 0)
  assert.equal(result.code, 'COMPARE_LOW')
  assert.equal(result.ping, 42)
  assert.match(result.msg, /A 91\/B 42 · Δ49/)
  assert.doesNotMatch(result.msg, /SECRET|token=|key=/)
})

test('site-compare rejects missing URLs, same destination and out-of-range minScore', async () => {
  const badBodies: any[] = [
    undefined,
    { urlB: 'https://b.example' }, // 沒有 urlA 也沒有 monitor.url
    { urlA: 'https://a.example', urlB: 'https://a.example/' }, // 正規化後同一站
    { urlA: 'https://a.example', urlB: 'https://b.example', minScore: 101 },
    { urlA: 'https://a.example', urlB: 'https://b.example', minScore: -1 },
    { urlA: 'https://a.example', urlB: 'https://b.example', extra: true }, // strict
  ]
  for (const body of badBodies) {
    let audited = false
    const result = await checkSiteCompare(
      { body }, Date.now(), undefined,
      { audit: async () => { audited = true; return report(90) } },
    )
    assert.equal(result.status, 0, JSON.stringify(body))
    assert.equal(result.code, 'COMPARE_CONFIG', JSON.stringify(body))
    assert.equal(audited, false)
  }
  const fallback = await checkSiteCompare(
    { url: 'https://a.example', body: { urlB: 'https://a.example/' } }, Date.now(), undefined,
    { audit: async () => report(90) },
  )
  assert.equal(fallback.code, 'COMPARE_CONFIG')
})

test('siteCompareConfigSchema is strict, defaults minScore and rejects the same destination', () => {
  const valid = siteCompareConfigSchema.safeParse({ urlA: 'https://a.example', urlB: 'https://b.example' })
  assert.equal(valid.success, true)
  if (valid.success) assert.equal(valid.data.minScore, 60)
  assert.equal(siteCompareConfigSchema.safeParse({ urlA: 'https://a.example' }).success, false)
  assert.equal(siteCompareConfigSchema.safeParse({ urlA: 'https://a.example', urlB: 'https://a.example/' }).success, false)
  assert.equal(siteCompareConfigSchema.safeParse({ urlA: 'https://a.example', urlB: 'https://b.example', extra: 1 }).success, false)
})

test('site-compare forwards shared audit options to both sites', async () => {
  const inputs: any[] = []
  await checkSiteCompare(
    { body: { urlA: 'https://a.example', urlB: 'https://b.example', keyword: 'hello', checks: { tls: false }, expectedStatus: 404 } },
    Date.now(), undefined,
    { audit: async input => { inputs.push(input); return compareReport(90, input.url) } },
  )
  assert.equal(inputs.length, 2)
  for (const input of inputs) {
    assert.equal(input.keyword, 'hello')
    assert.deepEqual(input.checks, { tls: false })
    assert.equal(input.expectedStatus, 404)
  }
})

test('site-compare saves one redacted compare-report on schedule but nothing on trials', async () => {
  const saved: any[] = []
  const deps = {
    audit: async ({ url }: { url: string }) => compareReport(88, `${url}?token=SECRET_TOKEN`, url.startsWith('https://b') ? ['headers'] : []),
    saveCompareReport: async (id: number, summary: any) => { saved.push({ id, summary }) },
  }
  const body = { urlA: 'https://a.example/', urlB: 'https://b.example/' }
  await checkSiteCompare({ id: 12, includeTrialResponse: true, body }, Date.now(), undefined, deps)
  assert.equal(saved.length, 0)
  await checkSiteCompare({ id: 12, body }, Date.now(), undefined, deps)
  assert.equal(saved.length, 1)
  assert.equal(saved[0].id, 12)
  assert.equal(saved[0].summary.viewportLabel, 'compare-report')
  assert.deepEqual(saved[0].summary.differentCheckIds, ['headers'])
  assert.equal(saved[0].summary.scoreDelta, 0)
  assert.equal(saved[0].summary.minScore, 60)
  const artifact = JSON.stringify(saved[0].summary)
  assert.doesNotMatch(artifact, /SECRET_TOKEN|token=/)
  assert.match(artifact, /https:\/\/a\.example\//)
})

test('site-compare returns ABORTED before any audit when the signal is already aborted', async () => {
  const controller = new AbortController()
  controller.abort()
  let audited = 0
  const result = await checkSiteCompare(
    { body: { urlA: 'https://a.example', urlB: 'https://b.example' } },
    Date.now(), controller.signal,
    { audit: async () => { audited++; return report(90) } },
  )
  assert.equal(result.status, 0)
  assert.equal(result.code, 'ABORTED')
  assert.equal(audited, 0)
})

test('site-compare checks the abort signal between the two audits', async () => {
  const controller = new AbortController()
  const seen: string[] = []
  const result = await checkSiteCompare(
    { body: { urlA: 'https://a.example', urlB: 'https://b.example' } },
    Date.now(), controller.signal,
    { audit: async ({ url }) => { seen.push(url); controller.abort(); return compareReport(90, url) } },
  )
  assert.equal(result.status, 0)
  assert.equal(result.code, 'ABORTED')
  assert.deepEqual(seen, ['https://a.example'])
})

test('site-compare degrades gracefully on audit errors and failed report saves', async () => {
  const failed = await checkSiteCompare(
    { body: { urlA: 'https://a.example', urlB: 'https://b.example' } }, Date.now(), undefined,
    { audit: async () => { throw new Error('fetch https://a.example/path?token=SECRET failed') } },
  )
  assert.equal(failed.status, 0)
  assert.equal(failed.code, 'COMPARE_ERROR')
  assert.doesNotMatch(failed.msg, /SECRET|token=/)

  const ok = await checkSiteCompare(
    { id: 13, body: { urlA: 'https://a.example', urlB: 'https://b.example' } }, Date.now(), undefined,
    { audit: async ({ url }) => compareReport(90, url), saveCompareReport: async () => { throw new Error('db down') } },
  )
  assert.equal(ok.status, 1)
  assert.equal(ok.code, 'COMPARE_OK')
  assert.equal(ok.ping, 90)
})

test('C8 競品模式：只看 Site A；落後超過容許分差才 DOWN，競品低分不影響', async () => {
  const run = (a: number, b: number, extra: Record<string, unknown>) => checkSiteCompare(
    { url: 'https://mine.example', body: JSON.stringify({ urlB: 'https://rival.example', minScore: 60, mode: 'lead', ...extra }) },
    Date.now(), undefined, { audit: async ({ url }: any) => report(url.includes('mine') ? a : b) },
  )
  const ahead = await run(90, 40, {})
  assert.equal(ahead.status, 1, 'competitor below minScore does not turn the monitor red')
  assert.equal(ahead.ping, 90, 'ping is your own score in lead mode')
  const behind = await run(80, 90, { leadMargin: 5 })
  assert.equal(behind.status, 0)
  assert.equal(behind.code, 'COMPARE_BEHIND')
  assert.match(behind.msg, /lead mode ±5 · behind by 10/)
  assert.equal((await run(86, 90, { leadMargin: 5 })).status, 1, 'within the allowed gap')
  const low = await run(50, 40, {})
  assert.equal(low.code, 'COMPARE_LOW', 'your own score below minScore is still LOW')
  assert.equal(siteCompareConfigSchema.safeParse({ urlA: 'https://a.example', urlB: 'https://b.example', mode: 'lead', leadMargin: 51 }).success, false)
})

test('I1: site-audit report save failures are logged and surfaced in the heartbeat message', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const result = await checkSiteAudit({ id: 9, url: 'https://example.com' }, Date.now(), undefined,
    { audit: async () => report(88), saveReport: async () => { throw new Error('disk full') } })
  assert.equal(result.status, 1)
  assert.match(result.msg, /report not saved/)
  assert.equal(warn.mock.callCount(), 1)
  assert.equal(warn.mock.calls[0]!.arguments[0], '[site-audit] report save failed')
})
