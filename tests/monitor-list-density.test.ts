import { test } from 'node:test'
import assert from 'node:assert/strict'
import { relativeAge, uptimeTone } from '../utils/monitor-list-density'

const now = Date.parse('2026-11-29T12:00:00.000Z')

test('relativeAge handles boundaries and missing values', () => {
  assert.equal(relativeAge(null, now), '—')
  assert.equal(relativeAge('invalid', now), '—')
  assert.equal(relativeAge('2026-11-29T11:59:30.000Z', now), 'just now')
  assert.equal(relativeAge('2026-11-29T11:59:00.000Z', now), '1m ago')
  assert.equal(relativeAge('2026-11-29T10:00:00.000Z', now), '2h ago')
  assert.equal(relativeAge('2026-11-27T12:00:00.000Z', now), '2d ago')
})

test('uptimeTone matches the shared SLA thresholds', () => {
  assert.match(uptimeTone(99), /green/)
  assert.match(uptimeTone(95), /yellow/)
  assert.match(uptimeTone(90), /orange/)
  assert.match(uptimeTone(89), /red/)
  assert.equal(uptimeTone(null), 'text-secondary')
})
