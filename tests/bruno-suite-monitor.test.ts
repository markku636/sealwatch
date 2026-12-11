import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BRUNO_SUITE_MSG_LIMIT, MAX_BRUNO_SUITE_COLLECTIONS, buildBrunoSuiteBody, parseBrunoSuiteConfig, summarizeSuiteCheck,
} from '../shared/bruno-suite-monitor'

// 計劃書 20261212-0010 P1：bruno-suite 監控的設定解析與心跳摘要（純函式）

test('parseBrunoSuiteConfig：預設 onFailure＝continue、字串 id 轉數字、可往返 buildBrunoSuiteBody', () => {
  const parsed = parseBrunoSuiteConfig('{"suiteIds":[12,"7"]}')
  assert.ok(parsed.ok)
  assert.deepEqual(parsed.ok && parsed.config, { version: 1, suiteIds: [12, 7], onFailure: 'continue' })
  const again = parseBrunoSuiteConfig(buildBrunoSuiteBody({ suiteIds: [3, 1], onFailure: 'stop' }))
  assert.deepEqual(again.ok && again.config, { version: 1, suiteIds: [3, 1], onFailure: 'stop' })
  assert.deepEqual(JSON.parse(buildBrunoSuiteBody({ suiteIds: [5] })), { version: 1, suiteIds: [5], onFailure: 'continue' })
})

test('parseBrunoSuiteConfig：壞 JSON、重複 id、超過上限、空清單、壞 onFailure 都拒絕', () => {
  const error = (raw: unknown, options?: { allowEmpty?: boolean }) => {
    const parsed = parseBrunoSuiteConfig(raw, options)
    assert.equal(parsed.ok, false, JSON.stringify(raw))
    return (parsed as { error: string }).error
  }
  assert.match(error('{not json'), /valid JSON/)
  assert.match(error('[1,2]'), /object/)
  assert.match(error({ suiteIds: [1, 1] }), /only once/)
  assert.match(error({ suiteIds: Array.from({ length: MAX_BRUNO_SUITE_COLLECTIONS + 1 }, (_, i) => i + 1) }), /At most 5/)
  assert.match(error({ suiteIds: [] }), /at least one/)
  assert.match(error(''), /at least one/)
  assert.match(error({ suiteIds: [0] }), /positive integers/)
  assert.match(error({ suiteIds: [1.5] }), /positive integers/)
  assert.match(error({ suiteIds: 'x' }), /array/)
  assert.match(error({ suiteIds: [1], onFailure: 'retry' }), /continue or stop/)
  assert.match(error({ version: 2, suiteIds: [1] }), /version/)
  // 複製出來的空監控與表單初值允許空清單
  const empty = parseBrunoSuiteConfig('', { allowEmpty: true })
  assert.deepEqual(empty.ok && empty.config, { version: 1, suiteIds: [], onFailure: 'continue' })
})

test('summarizeSuiteCheck：全部通過＝UP，訊息有計數與總耗時', () => {
  const summary = summarizeSuiteCheck([
    { name: 'Login flow', status: 'pass', steps: 3 },
    { name: 'Checkout', status: 'pass', steps: 7 },
  ], 4200)
  assert.deepEqual(summary, { status: 1, code: 'SUITE_PASSED', msg: '2/2 collections passed · 10 steps · 4.2 s' })
})

test('summarizeSuiteCheck：一個失敗＝DOWN，指出 collection、步驟、HTTP 與錯誤碼；略過的記為 not run', () => {
  const summary = summarizeSuiteCheck([
    { name: 'Login flow', status: 'pass', steps: 3 },
    { name: 'Checkout', status: 'fail', steps: 7, failedStep: { index: 2, name: 'Create order', httpStatus: 500, errorCode: 'ASSERTIONS_FAILED' } },
    { name: 'Refund', status: 'skipped', steps: 2 },
  ], 1000)
  assert.equal(summary.status, 0)
  assert.equal(summary.code, 'SUITE_FAILED')
  assert.equal(summary.msg, '1/3 collections failed · Checkout: step 3 "Create order" HTTP 500 (ASSERTIONS_FAILED) · 1 not run')
})

test('summarizeSuiteCheck：逾時與只有 busy', () => {
  const timeout = summarizeSuiteCheck([
    { name: 'A', status: 'pass', steps: 1 },
    { name: 'B', status: 'timeout', steps: 4 },
  ], 110_000, 110)
  assert.deepEqual(timeout, { status: 0, code: 'SUITE_TIMEOUT', msg: 'Check budget exceeded after 110 s · 1 collection not run' })
  const busy = summarizeSuiteCheck([{ name: 'A', status: 'pass', steps: 1 }, { name: 'B', status: 'busy', steps: 2 }], 500)
  assert.equal(busy.status, 2, '只有 busy 沒有真失敗 → PENDING（不發通知）')
  assert.equal(busy.code, 'SUITE_BUSY')
  // busy 加上真失敗仍是 DOWN
  assert.equal(summarizeSuiteCheck([{ name: 'A', status: 'busy' }, { name: 'B', status: 'error', errorCode: 'CONFIG_ERROR' }], 1).status, 0)
})

test('summarizeSuiteCheck：訊息 ≤ 240 字、網址不帶 query、最多列 2 個失敗', () => {
  const long = 'x'.repeat(300)
  const summary = summarizeSuiteCheck([
    { name: `${long}`, status: 'fail', failedStep: { index: 0, name: 'GET https://api.example.com/orders?token=secret#frag', httpStatus: 401, errorCode: 'ASSERTIONS_FAILED' } },
    { name: 'Second https://h.example/p?key=abc', status: 'fail', failedStep: { index: 1, name: 'step', httpStatus: null, errorCode: 'TIMEOUT' } },
    { name: 'Third', status: 'fail' },
  ], 10)
  assert.ok(summary.msg.length <= BRUNO_SUITE_MSG_LIMIT, String(summary.msg.length))
  assert.doesNotMatch(summary.msg, /token=|secret|key=abc/)
  const short = summarizeSuiteCheck([
    { name: 'A https://h.example/p?key=abc', status: 'fail', failedStep: { index: 0, name: 'GET https://api.example.com/x?token=secret', httpStatus: 401, errorCode: null } },
    { name: 'B', status: 'fail' }, { name: 'C', status: 'error', errorCode: 'CONFIG_ERROR' },
  ], 10)
  assert.doesNotMatch(short.msg, /token=|secret|key=abc/)
  assert.match(short.msg, /https:\/\/api\.example\.com\/x/)
  assert.match(short.msg, /\+1 more/)
  assert.doesNotMatch(short.msg, /C: /)
})
