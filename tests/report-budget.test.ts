import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorBudgetMinutes, errorBudgetTone, PERIOD_MINUTES } from '../utils/report-sort'

test('error budget uses period and target and flags overdrawn monitors', () => {
  assert.equal(PERIOD_MINUTES['30d'], 43200)
  assert.equal(errorBudgetMinutes(99, 433, '30d', 99), -1)
  assert.equal(errorBudgetMinutes(100, 0, '30d', 99.9), 43)
  assert.equal(errorBudgetMinutes(null, 100, '30d', 99), null)
  assert.equal(errorBudgetMinutes(99, 0, '1y', 95), 26280)
  assert.match(errorBudgetTone(-1), /red/)
  assert.match(errorBudgetTone(5), /yellow/)
  assert.match(errorBudgetTone(500), /green/)
  assert.equal(errorBudgetTone(null), 'text-secondary')
})
