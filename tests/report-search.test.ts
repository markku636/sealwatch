import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchReportRows } from '../utils/report-search'
import type { ReportRow } from '../utils/report-sort'

const rows: ReportRow[] = [
  {id:1, name:'API health', type:'http', groupName:'Core', uptimeValue:99, downtimeMinutes:0, checksUp:10, checksTotal:10, coverageValue:100, active:true},
  {id:2, name:'Worker queue', type:'bruno', groupName:'Jobs', uptimeValue:95, downtimeMinutes:5, checksUp:8, checksTotal:10, coverageValue:80, active:true},
]

test('empty query returns all rows and matching is case-insensitive', () => {
  assert.equal(matchReportRows(rows, ''), rows)
  assert.deepEqual(matchReportRows(rows, 'API').map(row => row.id), [1])
  assert.deepEqual(matchReportRows(rows, 'bruno').map(row => row.id), [2])
})

test('multiple terms are ANDed across name, type and group', () => {
  assert.deepEqual(matchReportRows(rows, 'worker jobs').map(row => row.id), [2])
  assert.deepEqual(matchReportRows(rows, 'worker core').map(row => row.id), [])
  assert.deepEqual(matchReportRows(rows, 'missing').map(row => row.id), [])
})
