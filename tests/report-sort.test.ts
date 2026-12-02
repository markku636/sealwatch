import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pingDeltaClass, sortReportRows, reportSummary, filterReportRows, reportFocusCounts, groupReportRows, uptimeColorClass, uptimeBarClass, uptimeDelta, uptimeDeltaClass, reportTrendSummary, type ReportRow } from '../utils/report-sort'

const rows: ReportRow[] = [
  { id: 1, name: 'alpha', uptimeValue: 99.9, downtimeMinutes: 1, checksUp: 100, checksTotal: 100, coverageValue: 100 },
  { id: 2, name: 'beta', uptimeValue: 94, downtimeMinutes: 20, checksUp: 80, checksTotal: 100, coverageValue: 80 },
  { id: 3, name: 'gamma', uptimeValue: null, downtimeMinutes: 0, checksUp: 0, checksTotal: 0, coverageValue: null },
]

test('report rows sort worst-first by default and nulls stay last', () => {
  assert.deepEqual(sortReportRows(rows, 'uptimeValue', 'asc').map(r => r.name), ['beta', 'alpha', 'gamma'])
  assert.deepEqual(sortReportRows(rows, 'uptimeValue', 'desc').map(r => r.name), ['alpha', 'beta', 'gamma'], 'missing uptime stays at the bottom in descending order too')
})

test('average response sorts numerically with unknown values at the bottom', () => {
  const pings: ReportRow[] = [
    {...rows[0]!, avgPing: 120},
    {...rows[1]!, avgPing: 8},
    {...rows[2]!, avgPing: null},
  ]
  assert.deepEqual(sortReportRows(pings, 'avgPing', 'asc').map(r => r.name), ['beta', 'alpha', 'gamma'])
  assert.deepEqual(sortReportRows(pings, 'avgPing', 'desc').map(r => r.name), ['alpha', 'beta', 'gamma'])
})

test('unknown downtime, checks and coverage sort last in both directions', () => {
  const withNull: ReportRow[] = [
    {...rows[0]!, downtimeMinutes:10, checksUp:5, coverageValue:100},
    {...rows[1]!, downtimeMinutes:null, checksUp:null, coverageValue:null},
  ]
  for (const key of ['downtimeMinutes','checksUp','coverageValue'] as const) {
    assert.deepEqual(sortReportRows(withNull, key, 'asc').map(r => r.name), ['alpha','beta'], `${key} asc`)
    assert.deepEqual(sortReportRows(withNull, key, 'desc').map(r => r.name), ['alpha','beta'], `${key} desc`)
  }
})

test('unknown time and response values stay at the bottom in both directions', () => {
  const timed: ReportRow[] = [
    {...rows[0]!, lastCheckedAt:'2026-11-30T10:00:00Z', avgPing:100},
    {...rows[1]!, lastCheckedAt:null, avgPing:null},
    {...rows[2]!, lastCheckedAt:'2026-11-30T09:00:00Z', avgPing:10},
  ]
  assert.deepEqual(sortReportRows(timed, 'lastCheckedAt', 'desc').map(r => r.name), ['alpha','gamma','beta'])
  assert.deepEqual(sortReportRows(timed, 'lastCheckedAt', 'asc').map(r => r.name), ['gamma','alpha','beta'])
  assert.deepEqual(sortReportRows(timed, 'avgPing', 'desc').map(r => r.name), ['alpha','gamma','beta'])
})

test('sorting does not mutate the source and is stable for equal values', () => {
  const input = [{...rows[0]!}, {...rows[1]!}, {...rows[2]!}]
  const first = sortReportRows(input, 'downtimeMinutes', 'asc')
  assert.equal(input[0]!.name, 'alpha')
  assert.deepEqual(first.map(r => r.name), ['gamma', 'alpha', 'beta'])
  assert.deepEqual(sortReportRows(input, 'downtimeMinutes', 'asc').map(r => r.name), first.map(r => r.name))
})

test('SLA target changes below-target counts and focus scope', () => {
  const targeted = [
    {...rows[0]!, uptimeValue:99.5}, {...rows[1]!, uptimeValue:99.5}, {...rows[2]!, uptimeValue:null},
  ] as ReportRow[]
  assert.equal(reportSummary(targeted, 99).belowTarget, 0)
  assert.equal(reportSummary(targeted, 99.9).belowTarget, 2)
  assert.equal(reportFocusCounts(targeted, 95).below99, 0)
  assert.equal(filterReportRows(targeted, 'below99', 99.9).length, 2, 'missing uptime is not an SLA breach')
})

test('summary ignores missing uptime but counts all downtime', () => {
  assert.deepEqual(reportSummary(rows), {
    monitors: 3, averageUptime: '96.95%', belowTarget: 1, totalDowntimeMinutes: 21, unknownUptime: 1,
  })
  assert.equal(reportSummary([{...rows[0]!, uptimeValue:Number.NaN}, {...rows[1]!, uptimeValue:null}]).unknownUptime, 2)
})

test('grouping produces named subtotals and a fallback bucket', () => {
  const grouped = groupReportRows([
    {...rows[0]!, groupId:2, groupName:'Beta'},
    {...rows[1]!, groupId:1, groupName:'Alpha'},
    {...rows[2]!},
  ])
  assert.deepEqual(grouped.map(group => group.name), ['Alpha', 'Beta', 'Ungrouped'])
  assert.equal(grouped[0]!.summary.monitors, 1)
  assert.equal(grouped[2]!.summary.totalDowntimeMinutes, 0)
})

test('uptime delta is signed, rounded and null-safe', () => {
  assert.equal(uptimeDelta(99.123, 98.456), 0.67)
  assert.equal(uptimeDelta(90, 95), -5)
  assert.equal(uptimeDelta(null, 95), null)
  assert.equal(uptimeDelta(95, null), null)
  assert.match(uptimeDeltaClass(1), /green/)
  assert.match(uptimeDeltaClass(-1), /red/)
  assert.equal(uptimeDeltaClass(0), 'text-secondary')
  assert.equal(uptimeDeltaClass(null), 'text-secondary')
})

test('trend summary counts improving and declining monitors', () => {
  const withDelta: ReportRow[] = [
    {...rows[0]!, uptimeDelta:2}, {...rows[1]!, uptimeDelta:-3}, {...rows[2]!},
  ]
  assert.deepEqual(reportTrendSummary(withDelta), {improving:1, declining:1})
  assert.deepEqual(reportTrendSummary(rows), {improving:0, declining:0})
})

test('uptime colour thresholds match the shared Uptime component', () => {
  assert.match(uptimeColorClass(99), /green/)
  assert.match(uptimeColorClass(95), /yellow/)
  assert.match(uptimeColorClass(90), /orange/)
  assert.match(uptimeColorClass(89), /red/)
  assert.equal(uptimeColorClass(null), 'text-secondary')
})

test('uptime colours follow the configured SLA target', () => {
  assert.match(uptimeColorClass(99.5, 99.9), /yellow/)
  assert.match(uptimeColorClass(99.5, 99), /green/)
  assert.match(uptimeColorClass(95, 99.9), /orange/)
  assert.match(uptimeBarClass(99.5, 99.9), /yellow/)
  assert.equal(uptimeColorClass(99.5, 99), uptimeColorClass(99.5))
})

test('response delta colour reflects slower or faster comparisons', () => {
  assert.match(pingDeltaClass(12), /red/)
  assert.match(pingDeltaClass(-8), /green/)
  assert.equal(pingDeltaClass(0), 'text-secondary')
  assert.equal(pingDeltaClass(null), 'text-secondary')
})
