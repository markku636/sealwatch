import { test } from 'node:test'
import assert from 'node:assert/strict'
// 純資料模組：不載入 Nitro runtime、DB 或 fetch。
import {
  FEED_LICENSE_META,
  FEED_MODE_STORAGE_KEY,
  commercialBadge,
  defaultSourcesForMode,
  feedLicense,
  isEnterpriseAllowed,
} from '../utils/feed-licenses'

const SOURCES = ['CISA KEV', 'OSV', 'NVD API 2.0', 'GitHub Advisory', 'OWASP Top 10', 'EUVD', 'CIRCL']

test('每個來源都有授權資訊，且都附官方 https 連結', () => {
  for (const source of SOURCES) {
    const meta = feedLicense(source)
    assert.ok(meta, `${source} 應有授權資訊`)
    assert.ok(meta!.license.length > 0, `${source} license 不可為空`)
    assert.ok(meta!.summary.length > 0, `${source} summary 不可為空`)
    assert.match(meta!.url, /^https:\/\//, `${source} 需官方 https 連結`)
  }
  assert.equal(Object.keys(FEED_LICENSE_META).length, SOURCES.length)
})

test('未知來源回 null，不臆測授權', () => {
  assert.equal(feedLicense('UNKNOWN'), null)
  assert.equal(isEnterpriseAllowed('UNKNOWN'), false)
})

test('企業模式只保留授權已確認可商用的來源（EUVD 除外）', () => {
  const enterprise = defaultSourcesForMode('enterprise', SOURCES)
  assert.deepEqual(enterprise, SOURCES.filter(s => s !== 'EUVD'))
  assert.equal(enterprise.length, 6)
  assert.equal(isEnterpriseAllowed('EUVD'), false)
  assert.equal(isEnterpriseAllowed('GitHub Advisory'), true)
  assert.equal(isEnterpriseAllowed('OWASP Top 10'), true)
})

test('個人模式保留全部來源且不改順序', () => {
  assert.deepEqual(defaultSourcesForMode('personal', SOURCES), SOURCES)
  assert.deepEqual(defaultSourcesForMode('personal', []), [])
})

test('授權分類對應顯示標籤', () => {
  assert.equal(commercialBadge('yes'), 'Commercial: allowed')
  assert.equal(commercialBadge('attribution'), 'Commercial: attribution')
  assert.equal(commercialBadge('share-alike'), 'Commercial: share-alike')
  assert.equal(commercialBadge('unverified'), 'Commercial: needs review')
})

test('模式儲存 key 固定，避免前後端不一致', () => {
  assert.equal(FEED_MODE_STORAGE_KEY, 'sealwatch:feed-mode')
})
