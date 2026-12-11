import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTrialResult, intervalParts, estimateNextCheck, certDaysTone } from '../utils/monitor-detail'

test('trial result: security scan detail becomes score, grade, risk, findings and the most severe one', () => {
  const result = parseTrialResult({ status: 0, ping: 64, code: 'SCAN_LOW', msg: 'Check failed', detail: 'Scan 64/100 (C) · high · 3 findings · blocking: 1 high · top: Session cookie without Secure · ownership not verified, path probes skipped' })
  assert.deepEqual(result, { passed: false, score: 64, grade: 'C', riskLevel: 'high', findings: 3, top: 'Session cookie without Secure', code: 'SCAN_LOW',
    message: 'Scan 64/100 (C) · high · 3 findings · blocking: 1 high · top: Session cookie without Secure · ownership not verified, path probes skipped' })
})

test('trial result: audit without detail keeps the score from ping and leaves the rest empty', () => {
  const result = parseTrialResult({ status: 1, ping: 88, code: 'WSA_OK', msg: 'Check passed' })!
  assert.equal(result.passed, true)
  assert.equal(result.score, 88)
  assert.equal(result.grade, null)
  assert.equal(result.findings, null)
  assert.equal(result.top, null)
  assert.equal(result.message, 'Check passed')
  assert.equal(parseTrialResult(null), null)
  // 「1 finding」單數也認得；沒有 top 就不亂抓
  assert.equal(parseTrialResult({ status: 1, ping: 90, detail: 'Scan 90/100 (A) · low · 1 finding' })!.findings, 1)
  assert.equal(parseTrialResult({ status: 1, ping: 90, detail: 'Scan 90/100 (A) · low · 1 finding' })!.top, null)
})

test('interval parts pick the largest whole unit', () => {
  assert.deepEqual(intervalParts(86400), { unit: 'day', count: 1 })
  assert.deepEqual(intervalParts(3600), { unit: 'hour', count: 1 })
  assert.deepEqual(intervalParts(5400), { unit: 'minute', count: 90 })
  assert.deepEqual(intervalParts(45), { unit: 'second', count: 45 })
  assert.deepEqual(intervalParts(Number.NaN), { unit: 'second', count: 0 })
})

test('next check estimate is last check plus interval, and only when still in the future', () => {
  const now = Date.parse('2026-12-11T12:00:00Z')
  assert.equal(estimateNextCheck('2026-12-11T06:00:00Z', 86400, now)?.toISOString(), '2026-12-12T06:00:00.000Z')
  assert.equal(estimateNextCheck('2026-12-09T06:00:00Z', 86400, now), null, 'an overdue estimate is not shown')
  assert.equal(estimateNextCheck(null, 86400, now), null)
  assert.equal(estimateNextCheck('not a date', 60, now), null)
})

test('certificate tone follows the TLS card thresholds', () => {
  assert.match(certDaysTone(3), /red/)
  assert.match(certDaysTone(10), /orange/)
  assert.match(certDaysTone(20), /amber|yellow/)
  assert.match(certDaysTone(90), /emerald/)
  assert.match(certDaysTone(null), /gray/)
})
