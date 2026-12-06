import { test } from 'node:test'
import assert from 'node:assert/strict'
import { statusPageSummary } from '../utils/status-page-summary'

test('頁首摘要：用整個狀態頁的群組彙總，不是本頁心跳', () => {
  const tabs = [{ count: 3, up: 0, down: 2, maintenance: 1, pending: 0 }, { count: 9, up: 9, down: 0, maintenance: 0, pending: 0 }]
  assert.deepEqual(statusPageSummary(tabs, [{ heartbeats: [] }]), { total: 12, up: 9, down: 2, maintenance: 1, source: 'states' })
})

test('沒有群組彙總（舊回應）時退回本頁心跳', () => {
  const rows = [{ heartbeats: [{ status: 1 }] }, { heartbeats: [{ status: 1 }, { status: 0 }] }, { heartbeats: null }, { heartbeats: [{ status: 3 }] }]
  assert.deepEqual(statusPageSummary([], rows), { total: 4, up: 1, down: 1, maintenance: 1, source: 'heartbeats' })
  assert.equal(statusPageSummary([{ count: 2 }], rows).source, 'heartbeats', '群組沒帶 up 就不信任')
})

test('只看異常時 count 變小，摘要卡仍用群組全部監控數', () => {
  const tabs = [{ count: 3, total: 10, up: 7, down: 2, maintenance: 1, pending: 0 }]
  assert.equal(statusPageSummary(tabs, []).total, 10)
})
