import { test } from 'node:test'
import assert from 'node:assert/strict'
// 只載入純設定層：unit test 不碰 auto-update.ts / update-database.ts / 任何 `~/` runtime 模組。
import {
  AUTO_UPDATE_INTERVALS,
  AUTO_UPDATE_KEYS,
  DEFAULT_AUTO_UPDATE_CONFIG,
  normalizeAutoUpdateConfig,
  isAutoUpdateDue,
} from '../server/services/security-scan/auto-update-config'

const FIVE_SOURCES = ['CISA KEV', 'OSV', 'NVD API 2.0', 'GitHub Advisory', 'OWASP Top 10', 'EUVD', 'CIRCL']

test('DEFAULT_AUTO_UPDATE_CONFIG: disabled / 24h / 五源', () => {
  assert.equal(DEFAULT_AUTO_UPDATE_CONFIG.enabled, false)
  assert.equal(DEFAULT_AUTO_UPDATE_CONFIG.intervalHours, 24)
  assert.deepEqual([...DEFAULT_AUTO_UPDATE_CONFIG.sources], FIVE_SOURCES)
})

test('AUTO_UPDATE_INTERVALS 與五個 Setting key 固定', () => {
  assert.deepEqual([...AUTO_UPDATE_INTERVALS], [6, 12, 24, 168])
  assert.equal(AUTO_UPDATE_KEYS.enabled, 'securityFeedAutoUpdateEnabled')
  assert.equal(AUTO_UPDATE_KEYS.intervalHours, 'securityFeedAutoUpdateIntervalHours')
  assert.equal(AUTO_UPDATE_KEYS.sources, 'securityFeedAutoUpdateSources')
  assert.equal(AUTO_UPDATE_KEYS.lastRunAt, 'securityFeedAutoUpdateLastRunAt')
  assert.equal(AUTO_UPDATE_KEYS.lastResult, 'securityFeedAutoUpdateLastResult')
})

test('normalize: null / 字串等非物件 → 回預設', () => {
  for (const raw of [null, undefined, 'oops', 42, true, ['x']]) {
    const config = normalizeAutoUpdateConfig(raw)
    assert.equal(config.enabled, false)
    assert.equal(config.intervalHours, 24)
    assert.deepEqual([...config.sources], FIVE_SOURCES)
  }
})

test("normalize: enabled 只接受 true 或字串 'true'", () => {
  assert.equal(normalizeAutoUpdateConfig({ enabled: true }).enabled, true)
  assert.equal(normalizeAutoUpdateConfig({ enabled: 'true' }).enabled, true)
  assert.equal(normalizeAutoUpdateConfig({ enabled: 'false' }).enabled, false)
  assert.equal(normalizeAutoUpdateConfig({ enabled: false }).enabled, false)
  assert.equal(normalizeAutoUpdateConfig({ enabled: 1 }).enabled, false)
})

test('normalize: 合法 interval（含字串）保留，非法值 → 24', () => {
  assert.equal(normalizeAutoUpdateConfig({ intervalHours: 6 }).intervalHours, 6)
  assert.equal(normalizeAutoUpdateConfig({ intervalHours: '12' }).intervalHours, 12)
  assert.equal(normalizeAutoUpdateConfig({ intervalHours: '168' }).intervalHours, 168)
  for (const bad of [999, '7', 'abc', NaN, null, undefined, {}]) {
    assert.equal(normalizeAutoUpdateConfig({ intervalHours: bad }).intervalHours, 24)
  }
})

test('normalize: 過濾未知來源並去重', () => {
  const config = normalizeAutoUpdateConfig({ sources: ['OSV', 'Bogus', 'OSV', 'CISA KEV', 42, null] })
  assert.deepEqual([...config.sources], ['OSV', 'CISA KEV'])
})

test('normalize: 空 sources / 全被過濾 / 非陣列 → 回預設五源', () => {
  for (const sources of [[], ['Bogus'], 'OSV', null, undefined, 7]) {
    const config = normalizeAutoUpdateConfig({ sources })
    assert.deepEqual([...config.sources], FIVE_SOURCES)
  }
})

test('normalize: 合法完整設定各欄位獨立正規化', () => {
  const config = normalizeAutoUpdateConfig({ enabled: 'true', intervalHours: '6', sources: ['NVD API 2.0'] })
  assert.equal(config.enabled, true)
  assert.equal(config.intervalHours, 6)
  assert.deepEqual([...config.sources], ['NVD API 2.0'])
})

const NOW = new Date('2026-01-01T12:00:00.000Z')

test('isAutoUpdateDue: lastRunAt null → true', () => {
  assert.equal(isAutoUpdateDue(null, 24, NOW), true)
})

test('isAutoUpdateDue: 剛跑過（1h 前, 24h interval）→ false', () => {
  assert.equal(isAutoUpdateDue('2026-01-01T11:00:00.000Z', 24, NOW), false)
})

test('isAutoUpdateDue: 超過 interval（25h 前, 24h interval）→ true', () => {
  assert.equal(isAutoUpdateDue('2025-12-31T11:00:00.000Z', 24, NOW), true)
})

test('isAutoUpdateDue: 非法 lastRunAt → true', () => {
  assert.equal(isAutoUpdateDue('not-a-date', 24, NOW), true)
  assert.equal(isAutoUpdateDue('', 24, NOW), true)
})

test('isAutoUpdateDue: 非法 interval 視為 24', () => {
  // 25h 前：NaN 不當成 0，應視為 24h → true；5h 前 → false。
  assert.equal(isAutoUpdateDue('2025-12-31T11:00:00.000Z', NaN, NOW), true)
  assert.equal(isAutoUpdateDue('2026-01-01T07:00:00.000Z', NaN, NOW), false)
})
