import {test} from 'node:test'
import assert from 'node:assert/strict'
import {applyTraceContext, generateTraceparent, traceIdFrom, traceUrl, userTraceparent, validTraceUrlTemplate} from '../shared/trace-context'

test('generated traceparent follows W3C format and never uses all-zero ids', () => {
  const {traceparent, traceId} = generateTraceparent()
  assert.match(traceparent, /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/)
  assert.equal(traceIdFrom(traceparent), traceId)
  let calls = 0
  const random = (size: number) => new Uint8Array(size).fill(calls++ === 0 ? 0 : 0xab)
  const retried = generateTraceparent(random)
  assert.equal(retried.traceId, 'ab'.repeat(16), 'all-zero trace id is redrawn')
  assert.equal(traceIdFrom('00-' + '0'.repeat(32) + '-' + 'a'.repeat(16) + '-01'), null)
  assert.equal(traceIdFrom('01-' + 'a'.repeat(32) + '-' + 'a'.repeat(16) + '-01'), null)
  assert.equal(traceIdFrom('garbage'), null)
  assert.equal(traceIdFrom(' 00-' + 'A'.repeat(32) + '-' + 'b'.repeat(16) + '-00 '), 'a'.repeat(32))
})

test('trace context is added only when enabled and never overrides a user header', () => {
  const off = applyTraceContext({accept:'*/*'}, false)
  assert.deepEqual(off, {headers:{accept:'*/*'}, traceId:null})
  const on = applyTraceContext({accept:'*/*'}, true)
  assert.match(on.headers.traceparent!, /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/)
  assert.equal(on.headers.traceparent!.slice(3, 35), on.traceId)
  const mine = '00-' + 'c'.repeat(32) + '-' + 'd'.repeat(16) + '-01'
  for (const enabled of [true, false]) {
    const kept = applyTraceContext({TraceParent:mine}, enabled)
    assert.deepEqual(kept.headers, {TraceParent:mine})
    assert.equal(kept.traceId, 'c'.repeat(32))
  }
  assert.equal(applyTraceContext({traceparent:'custom-format'}, true).traceId, null, 'non-W3C custom header is kept but reports no id')
  assert.equal(userTraceparent(['traceparent']), undefined)
})

test('trace URL templates must be http(s) and contain {traceId}', () => {
  assert.equal(validTraceUrlTemplate('https://tempo.example/trace/{traceId}'), true)
  assert.equal(validTraceUrlTemplate('https://tempo.example/trace/'), false)
  assert.equal(validTraceUrlTemplate('javascript:alert({traceId})'), false)
  assert.equal(validTraceUrlTemplate(''), false)
  const id = 'e'.repeat(32)
  assert.equal(traceUrl('https://g.example/explore?trace={traceId}&x={traceId}', id), `https://g.example/explore?trace=${id}&x=${id}`)
  assert.equal(traceUrl('https://g.example/{traceId}', 'not-hex'), null)
  assert.equal(traceUrl('', id), null)
})
