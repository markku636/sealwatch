import {test} from 'node:test'
import assert from 'node:assert/strict'
import {evaluateLatencyBaseline, scaledMad, baselineHours} from '../shared/latency-baseline'

test('latency baseline needs enough samples', () => {
  assert.equal(evaluateLatencyBaseline({median:100, mad:10, samples:19}, {median:500, samples:10}).status, 'insufficient')
  assert.equal(evaluateLatencyBaseline({median:100, mad:10, samples:50}, {median:500, samples:2}).status, 'insufficient')
  assert.equal(evaluateLatencyBaseline({median:null, mad:null, samples:0}, {median:null, samples:0}).ratio, null)
})

test('elevated needs both a robust z of 3 and 1.5x the usual latency', () => {
  const normal = evaluateLatencyBaseline({median:100, mad:10, samples:100}, {median:110, samples:20})
  assert.equal(normal.status, 'normal'); assert.equal(normal.ratio, 1.1); assert.equal(normal.zScore, 0.67)
  const elevated = evaluateLatencyBaseline({median:100, mad:10, samples:100}, {median:300, samples:20})
  assert.equal(elevated.status, 'elevated'); assert.equal(elevated.ratio, 3)
  // 非常穩定（MAD 0）：z 很大但只慢 1.2 倍 → 不算偏高
  assert.equal(evaluateLatencyBaseline({median:20, mad:0, samples:100}, {median:24, samples:20}).status, 'normal')
  // 變快不算異常
  assert.equal(evaluateLatencyBaseline({median:100, mad:10, samples:100}, {median:10, samples:20}).status, 'normal')
})

test('mad floor and baseline hours', () => {
  assert.equal(scaledMad(20, 0), 1.4826)
  assert.equal(Math.round(scaledMad(1000, 0) * 100) / 100, 74.13)
  assert.deepEqual(baselineHours(new Date('2026-12-07T05:30:00Z')), [4, 5])
  assert.deepEqual(baselineHours(new Date('2026-12-07T00:10:00Z')), [0, 23])
})
