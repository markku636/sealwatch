import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseCiGateRequest, outcomeForStatus, resultPassed, summarizeGate} from '../shared/ci-gate'

test('ci gate request needs exactly one selector and bounded timeout', () => {
  assert.equal(parseCiGateRequest({}).ok, false)
  assert.equal(parseCiGateRequest({monitorIds:[1], tag:'x'}).ok, false)
  assert.equal(parseCiGateRequest({monitorIds:[]}).ok, false)
  assert.equal(parseCiGateRequest({monitorIds:[0]}).ok, false)
  assert.equal(parseCiGateRequest({monitorIds:Array.from({length:51}, (_, i) => i + 1)}).ok, false)
  assert.equal(parseCiGateRequest({tag:'  '}).ok, false)
  assert.equal(parseCiGateRequest({tag:'prod', timeoutSeconds:121}).ok, false)
  assert.equal(parseCiGateRequest({tag:'prod', timeoutSeconds:1.5}).ok, false)
  assert.equal(parseCiGateRequest({tag:'prod', allowMaintenance:'yes'}).ok, false)
  const ok = parseCiGateRequest({monitorIds:[3, '3', 4], timeoutSeconds:10})
  assert.deepEqual(ok, {ok:true, value:{monitorIds:[3, 4], tag:undefined, timeoutSeconds:10, allowMaintenance:false}})
  const byTag = parseCiGateRequest({tag:' prod '})
  assert.ok(byTag.ok && byTag.value.tag === 'prod' && byTag.value.timeoutSeconds === 60)
})

test('ci gate passes only when every monitor is up', () => {
  assert.deepEqual([0, 1, 2, 3].map(outcomeForStatus), ['down', 'up', 'pending', 'maintenance'])
  assert.equal(resultPassed('maintenance', false), false)
  assert.equal(resultPassed('maintenance', true), true)
  assert.equal(resultPassed('timeout', true), false)
  const row = (passed: boolean) => ({id:1, name:'a', outcome:'up' as const, status:1, checkCode:'OK', checkedAt:null, passed})
  assert.deepEqual(summarizeGate([row(true), row(true)]), {passed:true, failed:0})
  assert.deepEqual(summarizeGate([row(true), row(false)]), {passed:false, failed:1})
  assert.deepEqual(summarizeGate([]), {passed:false, failed:0})
})
