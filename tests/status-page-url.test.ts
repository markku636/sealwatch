import { test } from 'node:test'
import assert from 'node:assert/strict'
// 純函式：不載入 Nuxt runtime。
import { buildStatusPageQuery, parseStatusPageQuery, sameQuery } from '../utils/status-page-url'

const groups = [10, 20, 30]

test('合法的 group／page 會被讀出', () => {
  assert.deepEqual(parseStatusPageQuery({ group: '20', page: '3' }, groups), { groupId: 20, page: 3, problems: false, perPage: null })
})

test('不存在的群組、非法頁碼回到預設', () => {
  assert.deepEqual(parseStatusPageQuery({ group: '99', page: '-1' }, groups), { groupId: 10, page: 1, problems: false, perPage: null })
  assert.deepEqual(parseStatusPageQuery({ group: 'abc', page: '1e9' }, groups), { groupId: 10, page: 1, problems: false, perPage: null })
  assert.deepEqual(parseStatusPageQuery({ group: ['30'], page: ['2'] }, groups), { groupId: 30, page: 2, problems: false, perPage: null })
  assert.deepEqual(parseStatusPageQuery({}, []), { groupId: null, page: 1, problems: false, perPage: null })
})

test('預設值不寫進網址，其他 query 保留', () => {
  assert.deepEqual(buildStatusPageQuery({ subscribed: '1', page: '4' }, { groupId: 10, page: 1 }, groups), { subscribed: '1' })
  assert.deepEqual(buildStatusPageQuery({}, { groupId: 30, page: 2 }, groups), { group: '30', page: '2' })
})

test('sameQuery 比對內容', () => {
  assert.ok(sameQuery({ a: '1' }, { a: '1' }))
  assert.ok(!sameQuery({ a: '1' }, { a: '1', page: '2' }))
})

test('P9-U8：只看異常寫進網址並可還原', () => {
  assert.equal(parseStatusPageQuery({ problems: '1' }, groups).problems, true)
  assert.equal(parseStatusPageQuery({ problems: 'yes' }, groups).problems, false)
  assert.deepEqual(buildStatusPageQuery({ problems: '1', subscribed: '1' }, { groupId: 10, page: 1, problems: false }, groups), { subscribed: '1' })
  assert.deepEqual(buildStatusPageQuery({}, { groupId: 20, page: 1, problems: true }, groups), { group: '20', problems: '1' })
})

test('每頁筆數：?per= 只收 1–50 的整數；null（狀態頁預設）不寫進網址', () => {
  assert.equal(parseStatusPageQuery({ per: '20' }, groups).perPage, 20)
  for (const bad of ['0', '51', '2.5', 'abc', '-5']) assert.equal(parseStatusPageQuery({ per: bad }, groups).perPage, null, bad)
  assert.deepEqual(buildStatusPageQuery({ per: '20', subscribed: '1' }, { groupId: 10, page: 1, perPage: null }, groups), { subscribed: '1' })
  assert.deepEqual(buildStatusPageQuery({}, { groupId: 10, page: 2, perPage: 50 }, groups), { page: '2', per: '50' })
})
