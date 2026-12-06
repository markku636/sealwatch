import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monthKey, neighbourMonths, parseMonth, shiftMonth } from '../shared/incident-month'

test('月份解析：只收 YYYY-MM，回 UTC 起訖', () => {
  const range = parseMonth('2026-02')!
  assert.equal(range.start.toISOString(), '2026-02-01T00:00:00.000Z')
  assert.equal(range.end.toISOString(), '2026-03-01T00:00:00.000Z')
  for (const bad of ['2026-13', '2026-2', '26-02', '1969-12', '2026-02-01', '', null, 3]) assert.equal(parseMonth(bad), null, String(bad))
  assert.equal(parseMonth('2026-12')!.end.toISOString(), '2027-01-01T00:00:00.000Z')
})

test('月份前後移與 key', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12')
  assert.equal(shiftMonth('2026-12', 1), '2027-01')
  assert.equal(monthKey(new Date('2026-07-31T23:59:59Z')), '2026-07')
})

test('跳到前／後一個有事件的月份（略過空月）', () => {
  const months = ['2026-11', '2026-08', '2026-03']
  assert.deepEqual(neighbourMonths('2026-08', months), { older: '2026-03', newer: '2026-11' })
  assert.deepEqual(neighbourMonths('2026-11', months), { older: '2026-08', newer: null })
  assert.deepEqual(neighbourMonths('2026-05', months), { older: '2026-03', newer: '2026-08' })
  assert.deepEqual(neighbourMonths('2026-03', ['bad', '2026-03']), { older: null, newer: null })
})
