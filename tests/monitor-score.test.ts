import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pingLabel, pingUnit } from '../shared/monitor-score'
import { PUSH_MONITOR_TYPES, SCHEDULED_MONITOR_TYPES } from '../shared/monitor-types'

const SCORE = new Set(['website-security-audit', 'site-audit', 'security-scan', 'site-compare'])

test('pingLabel shows a score for the 4 score types and milliseconds for the other scheduled types', () => {
  assert.equal(SCHEDULED_MONITOR_TYPES.length, 16)
  for (const type of [...SCHEDULED_MONITOR_TYPES, ...PUSH_MONITOR_TYPES]) {
    const label = pingLabel({ type, heartbeats: [{ ping: 85 }] })
    if (SCORE.has(type)) {
      assert.deepEqual(label, { kind: 'score', key: 'Score: {value}/100', params: { value: 85 } }, type)
      assert.equal(pingUnit(type), '/100', type)
    } else {
      assert.deepEqual(label, { kind: 'response', key: 'Response: {value}ms', params: { value: 85 } }, type)
      assert.equal(pingUnit(type), 'ms', type)
    }
  }
})

test('pingLabel returns null without a usable ping and rounds scores', () => {
  assert.equal(pingLabel({ type: 'http' }), null)
  assert.equal(pingLabel({ type: 'http', heartbeats: [] }), null)
  assert.equal(pingLabel({ type: 'http', heartbeats: [{ ping: null }] }), null)
  assert.equal(pingLabel({ type: 'website-security-audit', heartbeats: [{ ping: 0 }] }), null)
  assert.equal(pingLabel({ type: 'site-compare', heartbeats: [{ ping: 72.6 }] })!.params.value, 73)
  assert.equal(pingLabel({ type: 'http', heartbeats: [{ ping: 12.5 }] })!.params.value, 12.5)
  assert.equal(pingUnit(null), 'ms')
  assert.equal(pingUnit(undefined), 'ms')
})
