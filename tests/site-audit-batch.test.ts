import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runBatchAudit, rowFromReport } from '../server/services/site-audit/batch'
import type { AuditReport } from '../server/services/site-audit/audit'

function fakeReport(url: string, score: number): AuditReport {
  return {
    url, finalUrl: url, checkedAt: new Date().toISOString(), durationMs: 12, score,
    grade: score >= 90 ? 'A' : score >= 60 ? 'B' : 'F',
    checks: [{ id: 'http', label: '', status: score >= 60 ? 'pass' : 'fail', summary: '' }],
  }
}

test('rowFromReport matches the batch row shape used by re-check', () => {
  const report = fakeReport('https://a.example', 45)
  const row = rowFromReport('https://a.example', report)
  assert.equal(row.url, 'https://a.example')
  assert.equal(row.status, 'ok')
  assert.equal(row.score, 45)
  assert.equal(row.grade, 'F')
  assert.equal(row.error, null)
  assert.deepEqual(row.failedChecks, ['http'])
  assert.equal(row.findings.length, 1)
  assert.equal(row.findings[0]!.severity, 'fail')
})

test('batch audit keeps input order and summarises findings', async () => {
  const result = await runBatchAudit(
    ['https://a.example', 'https://b.example', 'https://c.example'], undefined,
    async ({ url }) => fakeReport(url, url.includes('b') ? 40 : 90), 2,
  )
  assert.deepEqual(result.results.map(row => row.url), ['https://a.example', 'https://b.example', 'https://c.example'])
  assert.deepEqual([result.passed, result.failed, result.errors], [2, 1, 0])
  assert.deepEqual(result.results[1]!.failedChecks, ['http'])
})

test('batch audit forwards expectedStatus to every URL', async () => {
  const seen: number[] = []
  await runBatchAudit(['https://a.example', 'https://b.example'], undefined, async input => {
    seen.push(input.expectedStatus ?? 0)
    return fakeReport(input.url, 90)
  }, 2, undefined, 404)
  assert.deepEqual(seen, [404, 404])
})

test('batch audit isolates a failing URL from the rest', async () => {
  const result = await runBatchAudit(['https://a.example', 'https://bad.example'], undefined, async ({ url }) => {
    if (url.includes('bad')) throw new Error('DESTINATION_DENIED')
    return fakeReport(url, 80)
  })
  assert.equal(result.results[0]!.status, 'ok')
  assert.equal(result.results[1]!.status, 'error')
  assert.equal(result.results[1]!.error, 'DESTINATION_DENIED')
  assert.deepEqual([result.passed, result.failed, result.errors], [1, 0, 1])
  assert.deepEqual(result.results[1]!.findings, [])
})

test('batch audit exposes grouped, bounded findings with references', async () => {
  const detail = Array.from({ length: 12 }, (_, i) => `detail ${i}`)
  const report: AuditReport = {
    ...fakeReport('https://a.example', 70),
    checks: [
      { id: 'http', label: 'HTTP response', status: 'pass', summary: 'HTTP 200' },
      { id: 'headers', label: 'Security headers', status: 'fail', summary: 'Missing 3', detail },
      { id: 'meta', label: 'Page metadata', status: 'warn', summary: 'Missing title' },
      { id: 'keyword', label: 'Keyword', status: 'warn', summary: 'Not found' },
    ],
  }
  const result = await runBatchAudit(['https://a.example'], undefined, async () => report)
  const row = result.results[0]!
  assert.deepEqual(row.failedChecks, ['headers'])
  assert.deepEqual(row.findings.map(finding => [finding.id, finding.severity, finding.category]), [
    ['headers', 'fail', 'Security'], ['meta', 'warn', 'SEO'], ['keyword', 'warn', 'SEO'],
  ])
  assert.equal(row.findings[0]!.detail.length, 8)
  assert.equal(row.findings[0]!.reference?.url, 'https://owasp.org/www-project-secure-headers/')
  assert.equal(row.findings[2]!.reference, undefined)
  // Summary counts must keep their original meaning after adding findings.
  assert.deepEqual([result.passed, result.failed, result.errors], [0, 1, 0])
})

test('D5：批次列帶首位元組時間；舊報告沒有 timing 時是 null', async () => {
  const { rowFromReport } = await import('../server/services/site-audit/batch')
  const report: any = { url: 'https://a', finalUrl: 'https://a/', checkedAt: '', durationMs: 50, score: 90, grade: 'A', checks: [] }
  assert.equal(rowFromReport('https://a', { ...report, timing: { dns: 1, connect: 2, tls: 3, ttfb: 42, download: 1 } }).ttfbMs, 42)
  assert.equal(rowFromReport('https://a', report).ttfbMs, null)
})
