import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeCadence } from '../utils/heartbeat-cadence'

test('median cadence, age and delayed threshold', () => {
  const beats = [
    {time:'2026-11-30T10:00:00.000Z'}, {time:'2026-11-30T10:01:00.000Z'},
    {time:'2026-11-30T10:03:00.000Z'}, {time:'2026-11-30T10:04:00.000Z'},
  ]
  const now = Date.parse('2026-11-30T10:06:00.000Z')
  const summary = summarizeCadence(beats, 60, now)
  assert.equal(summary.observedSec, 60)
  assert.equal(summary.intervalSec, 60)
  assert.equal(summary.ageSec, 120)
  assert.equal(summary.delayed, false)
  assert.equal(summary.ageText, '2m ago')
  assert.equal(summarizeCadence(beats, 60, Date.parse('2026-11-30T10:08:00.000Z')).delayed, true)
})

test('empty, null and SSR-safe values', () => {
  const empty = summarizeCadence([], 60, null)
  assert.equal(empty.intervalSec, 60)
  assert.equal(empty.ageSec, null)
  assert.equal(empty.delayed, false)
  assert.equal(empty.ageText, '—')
  assert.equal(summarizeCadence([null, {time:'bad'}], 30, null).intervalSec, 30)
})
