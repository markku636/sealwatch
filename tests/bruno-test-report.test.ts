import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reportToHtml, reportToCsv, reportSummaryText, compareReportSteps } from '../server/services/bruno/test-report'

const report = {
  id: '12', suiteId: 3, status: 'fail',
  startedAt: new Date('2026-11-29T00:00:00Z'), finishedAt: new Date('2026-11-29T00:00:01Z'),
  summary: { total: 1, passed: 0, failed: 1, skipped: 0, durationMs: 1000, extractedNames: [] },
  steps: [{
    stepIndex: 0, path: 'a.bru', name: '<script>alert(1)</script>', method: 'GET', status: 'fail',
    httpStatus: 500, elapsedMs: 12, errorCode: null,
    assertions: { passed: false, rules: [{ ruleId: 'bruno-1', source: 'status', operator: 'equals', passed: false, reason: 'value_mismatch', actual: '<img src=x>' }] },
    extractedNames: [],
  }],
}

test('HTML report is self-contained and escapes every dynamic value', () => {
  const html = reportToHtml(report as any)
  assert.ok(html.startsWith('<!doctype html>'))
  assert.ok(!html.includes('<script>'))
  assert.ok(!html.includes('<img src=x>'))
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(html.includes('&lt;img src=x&gt;'))
})

test('CSV report keeps a single row per step with escaped cells', () => {
  const csv = reportToCsv(report as any)
  assert.equal(csv.trim().split('\r\n').length, 2)
  assert.ok(csv.includes('<script>alert(1)</script>'))
  assert.ok(csv.includes('"<script>alert(1)</script>"'))
})

test('summary text includes step metadata but never extracted values', () => {
  const withValue = { ...report, steps: [{ ...(report as any).steps[0], extractedNames: ['token'] }] } as any
  const text = reportSummaryText(withValue)
  assert.match(text, /^Bruno test report #12: FAIL/)
  assert.match(text, /1\. .* \[GET\] — fail HTTP 500 · 12 ms · 0\/1 assertions · extracted: token/)
  assert.ok(!text.includes('<img src=x>'))
})

test('report comparison flags regressions, improvements and timing changes', () => {
  const before = { ...(report as any), status: 'pass', steps: [
    { ...(report as any).steps[0], status: 'pass', httpStatus: 200, elapsedMs: 100 },
    { ...(report as any).steps[0], stepIndex: 1, status: 'fail', elapsedMs: 300 },
  ] }
  const after = { ...(report as any), steps: [
    { ...(report as any).steps[0], status: 'fail', httpStatus: 500, elapsedMs: 150 },
    { ...(report as any).steps[0], stepIndex: 1, status: 'pass', elapsedMs: 120 },
    { ...(report as any).steps[0], stepIndex: 2, status: 'pass', elapsedMs: 20 },
  ] }
  const rows = compareReportSteps(before, after)
  assert.equal(rows.length, 3)
  assert.equal(rows[0].direction, 'regression')
  assert.equal(rows[0].elapsedDeltaMs, 50)
  assert.equal(rows[1].direction, 'improvement')
  assert.equal(rows[1].elapsedDeltaMs, -180)
  assert.equal(rows[2].direction, 'new')
})
