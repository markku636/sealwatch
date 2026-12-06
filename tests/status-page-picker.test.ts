import { test } from 'node:test'
import assert from 'node:assert/strict'
// 純函式：不載入 Nuxt runtime。
import { buildMonitorOptions, fetchAllMonitors, idsForTag, normalizeSelectedIds, statusDotClass, pickerShouldVirtualize, tagOptions } from '../utils/status-page-picker'

const monitors = [
  { id: 3, name: 'Test M-1-10', type: 'http', viewStatus: 'up', tags: [{ tag: { id: 7, name: 'prod', color: '#f00' } }] },
  { id: 1, name: 'Test M-1-2', type: 'push', viewStatus: 'down', tags: [{ id: 7, name: 'prod', color: '#f00' }, { id: 8, name: 'api' }] },
  { id: 2, name: 'Demo', type: 'elk', viewStatus: 'paused', tags: [] },
]

test('已加入的監控不出現在選項，名稱自然排序', () => {
  const options = buildMonitorOptions(monitors, [2])
  assert.deepEqual(options.map(o => o.label), ['Test M-1-2', 'Test M-1-10'])
  assert.equal(options[0].type, 'push')
  assert.equal(options[0].viewStatus, 'down')
})

test('兩種 tags 形狀都能讀，依標籤列出數量並可一次取出', () => {
  const options = buildMonitorOptions(monitors, [])
  assert.deepEqual(tagOptions(options).map(t => [t.label, t.count]), [['api', 1], ['prod', 2]])
  assert.deepEqual(idsForTag(options, 7).sort(), [1, 3])
})

test('選取值統一成不重複的數字 id', () => {
  assert.deepEqual(normalizeSelectedIds([3, '1', { value: 3 }, null, 'x']), [3, 1])
  assert.deepEqual(normalizeSelectedIds({ value: 9 }), [9])
  assert.deepEqual(normalizeSelectedIds(null), [])
})

test('狀態圓點：未知狀態當 pending', () => {
  assert.equal(statusDotClass('down'), 'bg-red-500')
  assert.equal(statusDotClass(undefined), statusDotClass('pending'))
  assert.equal(statusDotClass('weird'), statusDotClass('pending'))
})

test('依 cursor 取完所有頁（舊版只拿第一頁 100 筆）', async () => {
  const cursors: Array<string | null> = []
  const all = await fetchAllMonitors(async cursor => {
    cursors.push(cursor)
    if (cursor === null) return { ok: true, data: [monitors[0]], page: { hasMore: true, nextCursor: 'c2' } }
    return { ok: true, data: [monitors[1]], page: { hasMore: false, nextCursor: null } }
  })
  assert.deepEqual(all.map(m => m.id), [3, 1])
  assert.deepEqual(cursors, [null, 'c2'])
})

test('分頁上限與失敗回應會停止', async () => {
  let calls = 0
  const all = await fetchAllMonitors(async () => { calls++; return { ok: true, data: [monitors[0]], page: { hasMore: true, nextCursor: 'again' } } }, 3)
  assert.equal(calls, 3)
  assert.equal(all.length, 3)
  assert.deepEqual(await fetchAllMonitors(async () => ({ ok: false })), [])
})

test('超過 50 個選項才虛擬捲動', () => {
  assert.equal(pickerShouldVirtualize(0), false)
  assert.equal(pickerShouldVirtualize(50), false)
  assert.equal(pickerShouldVirtualize(51), true)
})
