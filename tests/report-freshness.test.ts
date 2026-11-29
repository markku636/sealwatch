import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reportFreshness, freshnessSortValue } from '../utils/report-freshness'

const now = Date.parse('2026-11-30T12:00:00.000Z')

test('freshness thresholds and deterministic SSR fallback', () => {
  assert.equal(reportFreshness('2026-11-30T11:58:00.000Z', now).text, '2m ago')
  assert.match(reportFreshness('2026-11-30T11:58:00.000Z', now).tone, /green/)
  assert.match(reportFreshness('2026-11-30T11:40:00.000Z', now).tone, /yellow/)
  assert.match(reportFreshness('2026-11-30T11:00:00.000Z', now).tone, /red/)
  assert.equal(reportFreshness(null, now).text, '—')
  assert.equal(reportFreshness('bad', now).text, '—')
  assert.equal(reportFreshness('2026-11-30T11:58:00.000Z', null).text, '2026-11-30 11:58')
})

test('sort values are epoch milliseconds with zero fallback', () => {
  assert.equal(freshnessSortValue('2026-11-30T11:00:00.000Z'), Date.parse('2026-11-30T11:00:00.000Z'))
  assert.equal(freshnessSortValue(null), 0)
  assert.equal(freshnessSortValue('bad'), 0)
})
