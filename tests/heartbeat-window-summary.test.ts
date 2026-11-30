import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeHeartbeatWindow } from '../utils/heartbeat-window-summary'

test('empty window reports zeros and no uptime', () => {
  assert.deepEqual(summarizeHeartbeatWindow([null, null]), {
    up:0, down:0, maintenance:0, unknown:0, empty:2, total:2,
    uptimePct:null, currentUpStreak:0, longestDownStreak:0, windowStart:null, windowEnd:null,
  })
})

test('window counts statuses, streaks and uptime', () => {
  const beats = [
    {status:0, time:'2026-11-29T10:00:00.000Z'}, {status:0, time:'2026-11-29T10:01:00.000Z'},
    {status:1, time:'2026-11-29T10:02:00.000Z'}, {status:3, time:'2026-11-29T10:03:00.000Z'},
    {status:1, time:'2026-11-29T10:04:00.000Z'}, {status:1, time:'2026-11-29T10:05:00.000Z'},
    null,
  ]
  const summary = summarizeHeartbeatWindow(beats)
  assert.equal(summary.up, 3)
  assert.equal(summary.down, 2)
  assert.equal(summary.maintenance, 1)
  assert.equal(summary.empty, 1)
  assert.equal(summary.uptimePct, 50)
  assert.equal(summary.currentUpStreak, 2)
  assert.equal(summary.longestDownStreak, 2)
  assert.equal(summary.windowStart, '2026-11-29T10:00')
  assert.equal(summary.windowEnd, '2026-11-29T10:05')
})
