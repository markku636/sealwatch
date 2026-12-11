import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkBrunoSuite, type BrunoSuiteDeps, type BrunoSuiteRow } from '../server/services/monitor/checkers/bruno-suite-checker'
import type { ExecuteBrunoTestOptions, ExecuteBrunoTestResult } from '../server/services/bruno/test-runner'

// 計劃書 20261212-0010 P1：checker 只負責順序、預算、失敗策略與彙總；runner 與資料表用假的注入。

const suites: BrunoSuiteRow[] = [
  { id: 11, name: 'Login', position: 0, definition: { steps: [{}, {}] } },
  { id: 12, name: 'Checkout', position: 1, definition: { steps: [{}, {}, {}] } },
  { id: 13, name: 'Refund', position: 2, definition: { steps: [{}] } },
]
const monitor = (body: Record<string, unknown> = {}) => ({ id: 99, workspaceId: 1, environmentId: 2, userId: 5, runId: 'b1946ac9-2d4e-4c5c-9b3f-2f6c1c0e1a11', timeout: 110,
  body: JSON.stringify({ version: 1, suiteIds: [11, 12, 13], onFailure: 'continue', ...body }) })
const pass = (id: number, steps = 1): ExecuteBrunoTestResult => ({ busy: false, runId: String(id), status: 'pass', summary: { total: steps, passed: steps } })
const fail = (id: number): ExecuteBrunoTestResult => ({ busy: false, runId: String(id), status: 'fail', summary: { total: 3, failed: 1 },
  failedStep: { index: 1, name: 'Create order', httpStatus: 500, errorCode: 'ASSERTIONS_FAILED' } })

function deps(outcomes: Record<number, ExecuteBrunoTestResult | ExecuteBrunoTestResult[]>, extra: Partial<BrunoSuiteDeps> = {}) {
  const calls: Array<{ id: number; options: ExecuteBrunoTestOptions }> = []
  const queue = new Map(Object.entries(outcomes).map(([id, value]) => [Number(id), Array.isArray(value) ? [...value] : [value]]))
  const value: BrunoSuiteDeps = {
    loadSuites: async () => suites,
    runSuite: async (suite, options) => {
      calls.push({ id: suite.id, options })
      const list = queue.get(suite.id)!
      return list.length > 1 ? list.shift()! : list[0]!
    },
    sleep: async () => {},
    runTimeoutMs: 120_000,
    ...extra,
  }
  return { value, calls }
}

test('依 position 順序跑、全部通過＝UP；ping＝總耗時；帶 monitor_run_id 與 trigger=monitor、不做清理', async () => {
  const { value, calls } = deps({ 11: pass(11, 2), 12: pass(12, 3), 13: pass(13, 1) })
  const result = await checkBrunoSuite(monitor(), Date.now(), undefined, value)
  assert.deepEqual(calls.map(call => call.id), [11, 12, 13])
  assert.equal(result.status, 1)
  assert.equal(result.code, 'SUITE_PASSED')
  assert.match(result.msg, /^3\/3 collections passed · 6 steps · /)
  assert.ok(result.ping >= 0)
  for (const call of calls) {
    assert.equal(call.options.trigger, 'monitor')
    assert.equal(call.options.monitorId, 99)
    assert.equal(call.options.monitorRunId, 'b1946ac9-2d4e-4c5c-9b3f-2f6c1c0e1a11')
    assert.equal(call.options.triggeredBy, 5)
    assert.equal(call.options.cleanup, false)
    assert.ok(call.options.budgetMs! <= 110_000 && call.options.budgetMs! > 0)
  }
})

test('onFailure=continue：失敗後仍跑完其餘，DOWN 並指出失敗的 collection 與步驟', async () => {
  const { value, calls } = deps({ 11: pass(11), 12: fail(12), 13: pass(13) })
  const result = await checkBrunoSuite(monitor(), Date.now(), undefined, value)
  assert.deepEqual(calls.map(call => call.id), [11, 12, 13])
  assert.equal(result.status, 0)
  assert.equal(result.code, 'SUITE_FAILED')
  assert.equal(result.msg, '1/3 collections failed · Checkout: step 2 "Create order" HTTP 500 (ASSERTIONS_FAILED)')
})

test('onFailure=stop：第一個失敗就停，剩下記為 not run', async () => {
  const { value, calls } = deps({ 11: fail(11), 12: pass(12), 13: pass(13) })
  const result = await checkBrunoSuite(monitor({ onFailure: 'stop' }), Date.now(), undefined, value)
  assert.deepEqual(calls.map(call => call.id), [11])
  assert.equal(result.status, 0)
  assert.match(result.msg, /1\/3 collections failed · Login: .* · 2 not run$/)
})

test('整次預算用完：後面的 collection 記 TIMEOUT，整次 DOWN', async () => {
  let clock = 1_000_000
  const { value, calls } = deps({ 11: pass(11), 12: pass(12), 13: pass(13) }, {
    now: () => clock,
    runSuite: async (suite, options) => { calls.push({ id: suite.id, options }); clock += 60_000; return pass(suite.id) },
  })
  const result = await checkBrunoSuite(monitor(), clock, undefined, value)
  // 預算 110 秒：第一個跑完剩 50 秒、第二個跑完已超過 → 第三個不跑
  assert.deepEqual(calls.map(call => call.id), [11, 12])
  assert.equal(calls[1]!.options.budgetMs, 50_000)
  assert.equal(result.status, 0)
  assert.equal(result.code, 'SUITE_TIMEOUT')
  assert.equal(result.msg, 'Check budget exceeded after 110 s · 1 collection not run')
})

test('整次預算取 monitor.timeout 與 worker 上限 −10 秒的較小值', async () => {
  const { value, calls } = deps({ 11: pass(11), 12: pass(12), 13: pass(13) }, { runTimeoutMs: 60_000 })
  await checkBrunoSuite(monitor(), Date.now(), undefined, value)
  assert.ok(calls[0]!.options.budgetMs! <= 50_000, String(calls[0]!.options.budgetMs))
  const short = deps({ 11: pass(11), 12: pass(12), 13: pass(13) })
  await checkBrunoSuite({ ...monitor(), timeout: 30 }, Date.now(), undefined, short.value)
  assert.ok(short.calls[0]!.options.budgetMs! <= 30_000)
})

test('collection 正在手動執行：重試 3 次仍忙 → busy；只有 busy 時回 PENDING', async () => {
  const sleeps: number[] = []
  const { value, calls } = deps({ 11: pass(11), 12: { busy: true }, 13: pass(13) }, { sleep: async ms => { sleeps.push(ms) } })
  const result = await checkBrunoSuite(monitor(), Date.now(), undefined, value)
  assert.deepEqual(calls.map(call => call.id), [11, 12, 12, 12, 12, 13])
  assert.equal(sleeps.length, 3)
  assert.ok(sleeps.every(ms => ms <= 2000))
  assert.equal(result.status, 2)
  assert.equal(result.code, 'SUITE_BUSY')
  // 第二次就不忙了 → 正常通過
  const retry = deps({ 11: pass(11), 12: [{ busy: true }, pass(12)], 13: pass(13) })
  assert.equal((await checkBrunoSuite(monitor(), Date.now(), undefined, retry.value)).status, 1)
})

test('沒有掛任何 collection、壞設定、未存檔 → CONFIG_ERROR', async () => {
  const none = deps({}, { loadSuites: async () => [] })
  const empty = await checkBrunoSuite(monitor(), Date.now(), undefined, none.value)
  assert.equal(empty.status, 0)
  assert.equal(empty.code, 'CONFIG_ERROR')
  assert.equal(none.calls.length, 0)
  const bad = await checkBrunoSuite({ ...monitor(), body: '{nope' }, Date.now(), undefined, deps({}).value)
  assert.equal(bad.code, 'CONFIG_ERROR')
  const unsaved = await checkBrunoSuite({ ...monitor(), id: undefined }, Date.now(), undefined, deps({}).value)
  assert.equal(unsaved.code, 'CONFIG_ERROR')
})

test('外層中斷：剩下的 collection 不跑，記為逾時', async () => {
  const controller = new AbortController()
  const { value, calls } = deps({ 11: pass(11), 12: pass(12), 13: pass(13) }, {
    runSuite: async (suite, options) => { calls.push({ id: suite.id, options }); controller.abort('RUN_DEADLINE'); return pass(suite.id) },
  })
  const result = await checkBrunoSuite(monitor(), Date.now(), controller.signal, value)
  assert.deepEqual(calls.map(call => call.id), [11])
  assert.equal(calls[0]!.options.signal, controller.signal)
  assert.equal(result.status, 0)
  assert.equal(result.code, 'SUITE_TIMEOUT')
})
