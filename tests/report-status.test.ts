import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filterReportStatus, reportStatusCounts, statusBadgeTone, type ReportRow } from '../utils/report-sort'

const rows: ReportRow[] = [
  {id:1, name:'a', uptimeValue:99, downtimeMinutes:0, checksUp:1, checksTotal:1, coverageValue:100, active:true, viewStatus:'up'},
  {id:2, name:'b', uptimeValue:90, downtimeMinutes:5, checksUp:1, checksTotal:2, coverageValue:50, active:true, viewStatus:'down'},
  {id:3, name:'c', uptimeValue:null, downtimeMinutes:0, checksUp:0, checksTotal:0, coverageValue:null, active:true, viewStatus:'stale'},
  {id:4, name:'d', uptimeValue:100, downtimeMinutes:0, checksUp:1, checksTotal:1, coverageValue:100, active:false, viewStatus:'paused'},
  {id:5, name:'e', uptimeValue:99, downtimeMinutes:0, checksUp:1, checksTotal:1, coverageValue:100, active:true, viewStatus:null},
]

test('status filters and counts handle every viewStatus', () => {
  assert.equal(filterReportStatus(rows, 'all'), rows)
  assert.deepEqual(filterReportStatus(rows, 'down').map(row => row.id), [2])
  assert.deepEqual(filterReportStatus(rows, 'stale').map(row => row.id), [3])
  assert.deepEqual(filterReportStatus(rows, 'paused').map(row => row.id), [4])
  assert.deepEqual(filterReportStatus(rows, 'pending').map(row => row.id), [5])
  assert.deepEqual(reportStatusCounts(rows), {all:5, up:1, down:1, maintenance:0, stale:1, paused:1, pending:1})
})

test('badge tones map to existing Nuxt UI classes', () => {
  assert.equal(statusBadgeTone('up'), 'badge-success')
  assert.equal(statusBadgeTone('down'), 'badge-danger')
  assert.equal(statusBadgeTone('stale'), 'badge-warning')
  assert.equal(statusBadgeTone(null), 'badge-secondary')
})
