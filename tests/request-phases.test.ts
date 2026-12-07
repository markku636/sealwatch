import {test} from 'node:test'
import assert from 'node:assert/strict'
import {emptyPhaseMedians, summarizeRequestPhases, type PhaseMedians} from '../shared/request-phases'

const medians = (samples: number, values: Partial<PhaseMedians>): PhaseMedians => ({...emptyPhaseMedians(), samples, ...values})

test('request phases: slowest phase and the phase that changed most', () => {
  const usual = medians(100, {dns: 2, connect: 10, tls: 20, ttfb: 80, download: 5})
  const summary = summarizeRequestPhases(medians(10, {dns: 2, connect: 11, tls: 22, ttfb: 400, download: 6}), usual)
  assert.equal(summary.slowest, 'ttfb')
  assert.deepEqual(summary.changed, {phase: 'ttfb', ratio: 5, deltaMs: 320})
  // 平常 0 ms 的 DNS（有快取）跳到 60 ms：比例以 1 ms 為下限，仍算變慢
  assert.equal(summarizeRequestPhases(medians(10, {dns: 60, connect: 10, tls: 20, ttfb: 80, download: 5}), {...usual, dns: 0}).changed?.phase, 'dns')
})

test('request phases: small or proportional changes and thin data are not flagged', () => {
  const usual = medians(100, {dns: 2, connect: 10, tls: 20, ttfb: 80, download: 5})
  // 只多 15 ms（< 20 ms）
  assert.equal(summarizeRequestPhases(medians(10, {dns: 2, connect: 25, tls: 20, ttfb: 80, download: 5}), usual).changed, null)
  // 多 30 ms 但只 1.4 倍
  assert.equal(summarizeRequestPhases(medians(10, {dns: 2, connect: 10, tls: 20, ttfb: 110, download: 5}), usual).changed, null)
  // 樣本不足
  assert.equal(summarizeRequestPhases(medians(2, {ttfb: 900}), usual).changed, null)
  assert.equal(summarizeRequestPhases(medians(10, {ttfb: 900}), medians(5, {ttfb: 80})).changed, null)
  // 重用連線：connect／tls 為 null 不算
  const reused = summarizeRequestPhases(medians(10, {dns: 1, connect: null, tls: null, ttfb: 70, download: 4}), usual)
  assert.equal(reused.changed, null); assert.equal(reused.slowest, 'ttfb')
  assert.equal(summarizeRequestPhases(emptyPhaseMedians(), emptyPhaseMedians()).slowest, null)
})
