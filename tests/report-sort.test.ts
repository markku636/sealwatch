import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sortReportRows, reportSummary, uptimeColorClass, type ReportRow } from '../utils/report-sort'

const rows: ReportRow[] = [
  { id: 1, name: 'alpha', uptimeValue: 99.9, downtimeMinutes: 1, checksUp: 100, checksTotal: 100, coverageValue: 100 },
  { id: 2, name: 'beta', uptimeValue: 94, downtimeMinutes: 20, checksUp: 80, checksTotal: 100, coverageValue: 80 },
  { id: 3, name: 'gamma', uptimeValue: null, downtimeMinutes: 0, checksUp: 0, checksTotal: 0, coverageValue: null },
]

test('report rows sort worst-first by default and nulls stay last', () => {
  assert.deepEqual(sortReportRows(rows, 'uptimeValue', 'asc').map(r => r.name), ['beta', 'alpha', 'gamma'])
  assert.deepEqual(sortReportRows(rows, 'uptimeValue', 'desc').map(r => r.name), ['gamma', 'alpha', 'beta'])
})

test('sorting does not mutate the source and is stable for equal values', () => {
  const input = [{...rows[0]!}, {...rows[1]!}, {...rows[2]!}]
  const first = sortReportRows(input, 'downtimeMinutes', 'asc')
  assert.equal(input[0]!.name, 'alpha')
  assert.deepEqual(first.map(r => r.name), ['gamma', 'alpha', 'beta'])
  assert.deepEqual(sortReportRows(input, 'downtimeMinutes', 'asc').map(r => r.name), first.map(r => r.name))
})

test('summary ignores missing uptime but counts all downtime', () => {
  assert.deepEqual(reportSummary(rows), {
    monitors: 3, averageUptime: '96.95%', belowTarget: 1, totalDowntimeMinutes: 21,
  })
})

test('uptime colour thresholds match the shared Uptime component', () => {
  assert.match(uptimeColorClass(99), /green/)
  assert.match(uptimeColorClass(95), /yellow/)
  assert.match(uptimeColorClass(90), /orange/)
  assert.match(uptimeColorClass(89), /red/)
  assert.equal(uptimeColorClass(null), 'text-secondary')
})
