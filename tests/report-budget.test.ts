import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorBudgetMinutes, errorBudgetTone, PERIOD_MINUTES } from '../utils/report-sort'

test('error budget uses period and target and flags overdrawn monitors', () => {
  assert.equal(PERIOD_MINUTES['30d'], 43200)
  assert.equal(errorBudgetMinutes(99, 433, '30d', 99), -1)
  assert.equal(errorBudgetMinutes(100, 0, '30d', 99.9), 43)
  assert.equal(errorBudgetMinutes(null, 100, '30d', 99), null)
  assert.equal(errorBudgetMinutes(99, 0, '1y', 95), 26280)
  assert.match(errorBudgetTone(-1, '30d', 99), /red/)
  assert.match(errorBudgetTone(5, '30d', 99), /yellow/)
  assert.match(errorBudgetTone(500, '30d', 99), /green/)
  assert.equal(errorBudgetTone(null, '30d', 99), 'text-secondary')
})

test('budget tone scales with the selected period and SLA target', () => {
  assert.match(errorBudgetTone(14, '24h', 99), /green/, 'a full short-window budget is not yellow')
  assert.match(errorBudgetTone(43, '30d', 99.9), /green/, 'a full strict-target budget is not yellow')
  assert.match(errorBudgetTone(8, '30d', 99.9), /yellow/)
  assert.match(errorBudgetTone(9, '30d', 99.9), /green/)
  assert.match(errorBudgetTone(2, '24h', 99), /yellow/)
})
