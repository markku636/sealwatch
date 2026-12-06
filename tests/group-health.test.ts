import { test } from 'node:test'
import assert from 'node:assert/strict'
// 純函式。
import { groupHealth } from '../server/utils/group-health'

test('群組健康：任一離線即 down，並回報各狀態數量', () => {
  assert.deepEqual(groupHealth([1, 0, 0, 3, null]), { status: 'down', down: 2, maintenance: 1, pending: 1, up: 1 })
  assert.equal(groupHealth([1, 3]).status, 'maintenance')
  assert.equal(groupHealth([1, 2]).status, 'pending')
  assert.equal(groupHealth([1, 1]).status, 'up')
  assert.equal(groupHealth([1, 7]).status, 'pending', '未知狀態碼當作等待中')
  assert.deepEqual(groupHealth([]), { status: 'unknown', down: 0, maintenance: 0, pending: 0, up: 0 })
})
