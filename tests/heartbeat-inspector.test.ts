import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeHeartbeat, heartbeatEventQuery } from '../utils/heartbeat-inspector'

test('describes beats with status, UTC time and optional score units', () => {
  const beat = {status:0, time:'2026-11-29T09:00:00.000Z', ping:42, msg:'Check failed', checkCode:'TIMEOUT'}
  const described = describeHeartbeat(beat)!
  assert.equal(described.timeUtc, '2026-11-29 09:00:00')
  assert.equal(described.statusLabel, 'Down')
  assert.match(described.tone, /red/)
  assert.equal(described.ping, '42ms')
  assert.equal(described.checkCode, 'TIMEOUT')
  assert.equal(describeHeartbeat({...beat, ping:80}, true)!.ping, '80/100')
})

test('null and missing fields are safe and event query prefers checkCode', () => {
  assert.equal(describeHeartbeat(null), null)
  assert.equal(describeHeartbeat({status:1})!.ping, '—')
  assert.equal(heartbeatEventQuery({checkCode:'CONNECTION_REFUSED', msg:'Check failed'}), 'CONNECTION_REFUSED')
  assert.equal(heartbeatEventQuery({msg:'Check failed'}), 'Check failed')
  assert.equal(heartbeatEventQuery(null), '')
})
