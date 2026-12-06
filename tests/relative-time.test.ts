import { test } from 'node:test'
import assert from 'node:assert/strict'
import { relativeTimeFrom } from '../utils/relative-time'

const now = Date.parse('2026-12-07T00:00:00Z')
test('相對時間跟著語系', () => {
  assert.equal(relativeTimeFrom('2026-12-06T23:59:50Z', 'en', now), 'now')
  assert.equal(relativeTimeFrom('2026-12-06T23:55:00Z', 'en', now), '5 minutes ago')
  assert.equal(relativeTimeFrom('2026-12-06T21:00:00Z', 'zh-TW', now), '3 小時前')
  assert.equal(relativeTimeFrom('2026-12-05T00:00:00Z', 'zh-TW', now), '前天')
  assert.equal(relativeTimeFrom('2026-12-07T00:10:00Z', 'en', now), 'in 10 minutes')
})
test('壞輸入回空字串、壞語系退回英文', () => {
  assert.equal(relativeTimeFrom(null), '')
  assert.equal(relativeTimeFrom('not a date'), '')
  assert.equal(relativeTimeFrom('2026-12-06T23:00:00Z', 'xx-!!', now), '1 hour ago')
})
