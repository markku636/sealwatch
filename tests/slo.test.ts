import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FAST_BURN, formatBudget, isValidSloTarget, sloSummary } from '../shared/slo'

const HOUR = 3_600_000, DAY = 86_400_000

test('預算＝整個視窗允許的停機時間；用量、剩餘、達成率', () => {
  const summary = sloSummary({ target: 99.9, windowDays: 30, window: { uptimeMs: 10 * DAY - 10 * 60_000, downtimeMs: 10 * 60_000 } })
  assert.equal(summary.budgetMs, 43 * 60_000 + 12_000, '99.9% over 30 days = 43m 12s')
  assert.equal(summary.usedMs, 600_000)
  assert.equal(summary.remainingMs, 2_592_000 - 600_000)
  assert.equal(summary.remainingRatio, 0.769)
  assert.equal(summary.attainment, 99.931)
  assert.equal(summary.state, 'healthy')
})

test('快速燒速要 1 小時與 6 小時同時偏高；預算用完優先', () => {
  const allowed = 0.001
  const span = (ratio: number, ms: number) => ({ uptimeMs: ms * (1 - ratio), downtimeMs: ms * ratio })
  const window = { uptimeMs: 5 * DAY, downtimeMs: 60_000 }
  const fast = sloSummary({ target: 99.9, windowDays: 30, window, hour: span(allowed * 20, HOUR), sixHours: span(allowed * 8, 6 * HOUR) })
  assert.equal(fast.state, 'fast-burn')
  assert.equal(fast.burnRate1h, 20)
  assert.equal(fast.burnRate6h, 8)
  const blip = sloSummary({ target: 99.9, windowDays: 30, window, hour: span(allowed * 20, HOUR), sixHours: span(allowed * 2, 6 * HOUR) })
  assert.equal(blip.state, 'healthy', 'a short spike alone is not a fast burn')
  assert.ok(FAST_BURN.hour > FAST_BURN.sixHours)
  const exhausted = sloSummary({ target: 99, windowDays: 7, window: { uptimeMs: DAY, downtimeMs: 2 * HOUR }, hour: span(1, HOUR), sixHours: span(1, 6 * HOUR) })
  assert.equal(exhausted.state, 'exhausted')
  assert.ok(exhausted.remainingRatio < 0)
})

test('沒有資料、目標驗證與時間格式', () => {
  const empty = sloSummary({ target: 99.5, windowDays: 28, window: { uptimeMs: 0, downtimeMs: 0 } })
  assert.equal(empty.state, 'no-data'); assert.equal(empty.attainment, null); assert.equal(empty.burnRate1h, null)
  for (const ok of [50, 99, 99.95, 99.999]) assert.ok(isValidSloTarget(ok), String(ok))
  for (const bad of [49.9, 100, 101, Number.NaN, '99.9', null]) assert.ok(!isValidSloTarget(bad), String(bad))
  assert.equal(formatBudget(2_592_000), '43m 12s')
  assert.equal(formatBudget(3 * HOUR + 5 * 60_000), '3h 5m')
  assert.equal(formatBudget(2 * DAY + 3 * HOUR), '2d 3h')
  assert.equal(formatBudget(8_000), '8s')
  assert.equal(formatBudget(-90_000), '-1m 30s')
  assert.equal(formatBudget(HOUR), '1h')
})
