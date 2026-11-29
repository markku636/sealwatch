import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeLatency } from '../utils/latency-percentiles'

test('empty and invalid buckets return null percentiles', () => {
  assert.deepEqual(summarizeLatency([]), {p50:null,p95:null,p99:null,min:null,max:null,slow:0,downBuckets:0,totalChecks:0})
  assert.deepEqual(summarizeLatency([{ping:null,count:2,down:1},{ping:-5},{ping:NaN}]), {
    p50:null,p95:null,p99:null,min:null,max:null,slow:0,downBuckets:1,totalChecks:2,
  })
})

test('nearest-rank percentiles ignore order and count slow/down buckets', () => {
  const summary = summarizeLatency([
    {ping:100,count:10,down:1}, {ping:10,count:20,down:0},
    {ping:50,count:30,down:0}, {ping:200,count:5,down:0},
  ])
  assert.equal(summary.p50, 50)
  assert.equal(summary.p95, 200)
  assert.equal(summary.p99, 200)
  assert.equal(summary.min, 10)
  assert.equal(summary.max, 200)
  assert.equal(summary.slow, 0)
  assert.equal(summary.downBuckets, 1)
  assert.equal(summary.totalChecks, 65)
})
