import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filterHeartbeatEvents, summarizeHeartbeatEvents, type HeartbeatEvent } from '../utils/heartbeat-events'

const events: HeartbeatEvent[] = [
  {status:0, msg:'Check failed', checkCode:'CONNECTION_REFUSED', time:'2026-11-29T09:00:00.000Z'},
  {status:3, msg:'Under maintenance', time:'2026-11-29T08:00:00.000Z'},
  {status:1, msg:'Up', time:'2026-11-29T07:00:00.000Z'},
  {status:0, msg:'Check failed', checkCode:'TIMEOUT', time:'2026-11-28T09:00:00.000Z'},
]

test('filters by status and case-insensitive keyword', () => {
  assert.equal(filterHeartbeatEvents(events, 'all', '').length, 4)
  assert.equal(filterHeartbeatEvents(events, 'down', '').length, 2)
  assert.equal(filterHeartbeatEvents(events, 'maintenance', '').length, 1)
  assert.equal(filterHeartbeatEvents(events, 'up', '').length, 1)
  assert.deepEqual(filterHeartbeatEvents(events, 'down', 'connection_refused').map(e => e.checkCode), ['CONNECTION_REFUSED'])
  assert.equal(filterHeartbeatEvents(events, 'all', 'UP').length, 1)
  assert.equal(filterHeartbeatEvents(events, 'down', 'not-found').length, 0)
})

test('summary counts outage/maintenance and uses a hydration-safe UTC timestamp', () => {
  assert.deepEqual(summarizeHeartbeatEvents(events), {
    downCount: 2,
    maintenanceCount: 1,
    lastDownAt: '2026-11-29 09:00:00',
  })
  assert.deepEqual(summarizeHeartbeatEvents([]), {downCount:0, maintenanceCount:0, lastDownAt:null})
})
