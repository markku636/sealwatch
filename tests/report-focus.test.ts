import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filterReportRows, reportFocusCounts, type ReportRow } from '../utils/report-sort'

const rows: ReportRow[] = [
  {id:1, name:'good', uptimeValue:99.9, downtimeMinutes:0, checksUp:10, checksTotal:10, coverageValue:100, active:true},
  {id:2, name:'bad', uptimeValue:95, downtimeMinutes:20, checksUp:8, checksTotal:10, coverageValue:80, active:true},
  {id:3, name:'unknown', uptimeValue:null, downtimeMinutes:0, checksUp:0, checksTotal:0, coverageValue:null, active:true},
  {id:4, name:'paused', uptimeValue:100, downtimeMinutes:0, checksUp:10, checksTotal:10, coverageValue:100, active:false},
]

test('focus filters treat missing uptime as a problem', () => {
  assert.deepEqual(filterReportRows(rows, 'all').map(row => row.name), ['good','bad','unknown','paused'])
  assert.deepEqual(filterReportRows(rows, 'below99').map(row => row.name), ['bad','unknown'])
  assert.deepEqual(filterReportRows(rows, 'downtime').map(row => row.name), ['bad'])
  assert.deepEqual(filterReportRows(rows, 'paused').map(row => row.name), ['paused'])
})

test('focus counts match the summary and CSV scope', () => {
  assert.deepEqual(reportFocusCounts(rows), {all:4, below99:2, downtime:1, paused:1, lowCoverage:2, overBudget:4, declining:0, improving:0})
  assert.equal(reportFocusCounts(rows).below99, rows.filter(row => row.uptimeValue === null || row.uptimeValue < 99).length)
})

test('low coverage focus includes missing and sparse coverage', () => {
  assert.deepEqual(filterReportRows(rows, 'lowCoverage').map(row => row.name), ['bad','unknown'])
  assert.equal(filterReportRows([{...rows[0]!, coverageValue:100}], 'lowCoverage').length, 0)
})

test('comparison focuses filter by the direction of uptime change', () => {
  const compared: ReportRow[] = [
    {...rows[0]!, uptimeDelta: 2},
    {...rows[1]!, uptimeDelta: -1.5},
    {...rows[2]!, uptimeDelta: null},
  ]
  assert.deepEqual(filterReportRows(compared, 'improving').map(row => row.name), ['good'])
  assert.deepEqual(filterReportRows(compared, 'declining').map(row => row.name), ['bad'])
  assert.equal(reportFocusCounts(compared).improving, 1)
  assert.equal(reportFocusCounts(compared).declining, 1)
})
