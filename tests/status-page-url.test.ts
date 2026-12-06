import { test } from 'node:test'
import assert from 'node:assert/strict'
// 純函式：不載入 Nuxt runtime。
import { buildStatusPageQuery, parseStatusPageQuery, sameQuery } from '../utils/status-page-url'

const groups = [10, 20, 30]

test('合法的 group／page 會被讀出', () => {
  assert.deepEqual(parseStatusPageQuery({ group: '20', page: '3' }, groups), { groupId: 20, page: 3 })
})

test('不存在的群組、非法頁碼回到預設', () => {
  assert.deepEqual(parseStatusPageQuery({ group: '99', page: '-1' }, groups), { groupId: 10, page: 1 })
  assert.deepEqual(parseStatusPageQuery({ group: 'abc', page: '1e9' }, groups), { groupId: 10, page: 1 })
  assert.deepEqual(parseStatusPageQuery({ group: ['30'], page: ['2'] }, groups), { groupId: 30, page: 2 })
  assert.deepEqual(parseStatusPageQuery({}, []), { groupId: null, page: 1 })
})

test('預設值不寫進網址，其他 query 保留', () => {
  assert.deepEqual(buildStatusPageQuery({ subscribed: '1', page: '4' }, { groupId: 10, page: 1 }, groups), { subscribed: '1' })
  assert.deepEqual(buildStatusPageQuery({}, { groupId: 30, page: 2 }, groups), { group: '30', page: '2' })
})

test('sameQuery 比對內容', () => {
  assert.ok(sameQuery({ a: '1' }, { a: '1' }))
  assert.ok(!sameQuery({ a: '1' }, { a: '1', page: '2' }))
})
