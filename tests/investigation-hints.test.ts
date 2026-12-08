import {test} from 'node:test'
import assert from 'node:assert/strict'
import {investigationHints, hintText, type HintHeartbeat, type HintInput} from '../shared/investigation-hints'

const beat = (minutesAgo: number, status: number, checkCode: string | null, configVersion = 1): HintHeartbeat =>
  ({time: new Date(Date.UTC(2026, 11, 8, 2, 0) - minutesAgo * 60_000).toISOString(), status, checkCode, configVersion})
const input = (patch: Partial<HintInput>): HintInput => ({type: 'http', heartbeats: [], tls: null, latency: null, phases: null, related: null, flowStep: null, failedChecks: [], ...patch})
const ids = (hints: ReturnType<typeof investigationHints>) => hints.map(hint => hint.id)

test('hints: healthy monitor has nothing to say', () => {
  assert.deepEqual(investigationHints(input({heartbeats: [beat(0, 1, 'CHECK_OK'), beat(1, 1, 'CHECK_OK')]})), [])
})

test('hints: failure code, config change, shared outage and streak, ordered by confidence', () => {
  const hints = investigationHints(input({
    heartbeats: [beat(0, 0, 'HTTP_STATUS', 3), beat(1, 0, 'HTTP_STATUS', 3), beat(2, 1, 'CHECK_OK', 2), beat(3, 1, 'CHECK_OK', 2)],
    related: {down: 4, total: 20},
  }))
  assert.deepEqual(ids(hints), ['http-status', 'config-change', 'shared', 'since'])
  assert.deepEqual(hints[1]!.params, {from: 2, to: 3})
  assert.equal(hints[3]!.params!.count, 2)
  assert.match(hintText(hints[2]!), /^\[high\] 4 other monitors started failing at the same time/)
  // 只有 1 個其他監控同時掛：不算共同原因
  assert.ok(!ids(investigationHints(input({heartbeats: [beat(0, 0, 'TIMEOUT'), beat(1, 1, 'CHECK_OK')], related: {down: 1, total: 5}}))).includes('shared'))
})

test('hints: browser flow element missing vs other step failures, and score checks', () => {
  const failing = [beat(0, 0, 'FLOW_STEP_FAILED'), beat(5, 1, 'FLOW_OK')]
  const missing = investigationHints(input({type: 'browser-flow', heartbeats: failing, flowStep: {index: 3, action: 'click', detail: 'locator.click: Timeout 5000ms exceeded.'}}))
  assert.equal(missing[0]!.id, 'ui-changed'); assert.equal(missing[0]!.params!.step, 3)
  assert.equal(investigationHints(input({heartbeats: failing, flowStep: {index: 2, action: 'assertText', detail: 'TEXT_MISMATCH'}}))[0]!.id, 'flow-step')
  const score = investigationHints(input({heartbeats: [beat(0, 0, 'AUDIT_LOW')], failedChecks: ['headers', 'tls']}))
  assert.equal(score[0]!.id, 'score'); assert.equal(score[0]!.params!.checks, 'headers, tls'); assert.match(score[0]!.next, /\{checks\}/)
})

test('hints: flapping, slow phase, TLS problems', () => {
  const flapping = Array.from({length: 12}, (_, i) => beat(i, i % 2 ? 1 : 0, i % 2 ? 'CHECK_OK' : 'TIMEOUT'))
  assert.ok(ids(investigationHints(input({heartbeats: flapping}))).includes('flapping'))
  const phases: any = {recent: {}, baseline: {}, slowest: 'ttfb', changed: {phase: 'ttfb', ratio: 5, deltaMs: 320}}
  const slow = investigationHints(input({heartbeats: [beat(0, 1, 'CHECK_OK')], phases, latency: {status: 'elevated', ratio: 4}}))
  assert.deepEqual(ids(slow), ['slow-phase'], 'phase breakdown wins over the plain latency hint')
  assert.deepEqual(slow[0]!.params, {phase: 'TTFB', ratio: 5, delta: 320})
  assert.deepEqual(ids(investigationHints(input({heartbeats: [beat(0, 1, 'CHECK_OK')], latency: {status: 'elevated', ratio: 3}}))), ['slow'])
  assert.deepEqual(ids(investigationHints(input({heartbeats: [beat(0, 1, 'CHECK_OK')], tls: {daysRemaining: 6, valid: true}}))), ['tls-expiring'])
  assert.deepEqual(ids(investigationHints(input({heartbeats: [beat(0, 1, 'CHECK_OK')], tls: {daysRemaining: -2, valid: false}}))), ['tls'])
  // TLS_ERROR 已經有 tls 提示時不重複
  assert.equal(ids(investigationHints(input({heartbeats: [beat(0, 0, 'TLS_ERROR')], tls: {daysRemaining: 0, valid: false}}))).filter(id => id === 'tls').length, 1)
})
