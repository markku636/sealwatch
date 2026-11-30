import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeOutages, formatDuration } from '../utils/outage-episodes'

test('empty and healthy windows have no outage episodes', () => {
  const empty = summarizeOutages([], 60)
  assert.equal(empty.count, 0)
  assert.equal(empty.longestMs, null)
  assert.equal(empty.mttrMs, null)
  assert.deepEqual(empty.recent, [])
  assert.equal(summarizeOutages([{status:1},{status:3},null], 60).count, 0)
})

test('consecutive down beats merge into one timed episode', () => {
  const summary = summarizeOutages([
    {status:1, time:'2026-11-29T10:05:00.000Z'},
    {status:0, time:'2026-11-29T10:04:00.000Z', checkCode:'TIMEOUT'},
    {status:0, time:'2026-11-29T10:03:00.000Z', checkCode:'CONNECTION_REFUSED'},
    {status:0, time:'2026-11-29T10:02:00.000Z', checkCode:'CONNECTION_REFUSED'},
    {status:1, time:'2026-11-29T10:01:00.000Z'},
  ], 60)
  assert.equal(summary.count, 1)
  assert.equal(summary.longestMs, 3 * 60000)
  assert.equal(summary.mttrMs, 3 * 60000)
  assert.equal(summary.recent[0]!.checkCode, 'TIMEOUT')
  assert.equal(summary.recent[0]!.start, '2026-11-29T10:02')
  assert.equal(summary.recent[0]!.checks, 3, 'three consecutive DOWN checks are counted')
})

test('an ongoing outage is flagged and excluded from completed MTTR', () => {
  const completed = summarizeOutages([
    {status:1, time:'2026-11-29T10:05:00.000Z'},
    {status:0, time:'2026-11-29T10:04:00.000Z'},
    {status:0, time:'2026-11-29T10:03:00.000Z'},
    {status:1, time:'2026-11-29T10:02:00.000Z'},
  ], 60)
  const withOngoing = summarizeOutages([
    {status:0, time:'2026-11-29T10:09:00.000Z'},
    {status:0, time:'2026-11-29T10:08:00.000Z'},
    {status:1, time:'2026-11-29T10:05:00.000Z'},
    {status:0, time:'2026-11-29T10:04:00.000Z'},
    {status:0, time:'2026-11-29T10:03:00.000Z'},
    {status:1, time:'2026-11-29T10:02:00.000Z'},
  ], 60)
  assert.equal(completed.mttrMs, 2 * 60000)
  assert.equal(withOngoing.mttrMs, completed.mttrMs, 'the still-open episode does not skew MTTR')
  assert.equal(withOngoing.count, 2)
  assert.equal(withOngoing.recent[0]!.ongoing, true)
  assert.equal(withOngoing.recent[0]!.checks, 2)
  assert.equal(withOngoing.recent[1]!.checks, 2)
  assert.equal(completed.recent[0]!.ongoing, undefined)
})

test('separate episodes count independently and null gaps do not split them', () => {
  const summary = summarizeOutages([
    {status:0, time:'2026-11-29T11:00:00.000Z'}, null,
    {status:1, time:'2026-11-29T10:30:00.000Z'},
    {status:0, time:'2026-11-29T10:00:00.000Z'},
    {status:0, time:'bad-time'},
  ], 60)
  assert.equal(summary.count, 2)
  assert.equal(summary.longestMs, 60000)
  assert.equal(summary.recent.length, 2)
  assert.equal(formatDuration(3 * 60000), '3m')
  assert.equal(formatDuration(90 * 60000), '1h 30m')
  assert.equal(formatDuration(null), '—')
})
