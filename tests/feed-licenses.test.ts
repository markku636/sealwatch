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
  ALL_FEED_SOURCES,
  RECOMMENDED_FEED_SOURCES,
  PACKAGE_FEED_SOURCES,
  isPackageFeed,
  isRecommendedFeed,
  recommendedSourcesForMode,
  storedFeedMode,
} from '../utils/feed-licenses'
import { FEED_SOURCES, RECOMMENDED_FEED_SOURCES as SERVER_RECOMMENDED } from '../server/services/security-scan/feeds'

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

test('預設勾選：前端與伺服器同一份；常用必要四個，套件生態系來源不預設', () => {
  assert.deepEqual([...ALL_FEED_SOURCES], [...FEED_SOURCES])
  assert.deepEqual([...RECOMMENDED_FEED_SOURCES], [...SERVER_RECOMMENDED])
  assert.deepEqual([...RECOMMENDED_FEED_SOURCES], ['CISA KEV', 'NVD API 2.0', 'OWASP Top 10', 'EUVD'])
  for (const source of PACKAGE_FEED_SOURCES) {
    assert.ok((ALL_FEED_SOURCES as readonly string[]).includes(source), source)
    assert.equal(isRecommendedFeed(source), false, source)
    assert.equal(isPackageFeed(source), true, source)
  }
  assert.equal(isPackageFeed('CISA KEV'), false)
})

test('預設勾選依模式：個人四個；企業排除授權未確認的 EUVD', () => {
  assert.deepEqual(recommendedSourcesForMode('personal'), ['CISA KEV', 'NVD API 2.0', 'OWASP Top 10', 'EUVD'])
  assert.deepEqual(recommendedSourcesForMode('enterprise'), ['CISA KEV', 'NVD API 2.0', 'OWASP Top 10'])
  const copy = recommendedSourcesForMode('personal')
  copy.push('OSV')
  assert.equal(recommendedSourcesForMode('personal').length, 4, '回傳新陣列，不共用')
})

test('storedFeedMode：沒有 storage 或值不明時是個人模式', () => {
  const original = (globalThis as any).localStorage
  try {
    delete (globalThis as any).localStorage
    assert.equal(storedFeedMode(), 'personal')
    ;(globalThis as any).localStorage = { getItem: () => 'enterprise' }
    assert.equal(storedFeedMode(), 'enterprise')
    ;(globalThis as any).localStorage = { getItem: () => 'weird' }
    assert.equal(storedFeedMode(), 'personal')
    ;(globalThis as any).localStorage = { getItem: () => { throw new Error('blocked') } }
    assert.equal(storedFeedMode(), 'personal')
  } finally {
    if (original === undefined) delete (globalThis as any).localStorage
    else (globalThis as any).localStorage = original
  }
})
