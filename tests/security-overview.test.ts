import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildSecurityOverview, filterSecurityOverview, normalizeGrade, reportHost, sortSecurityOverview } from '../shared/security-overview'
import { securityOverview, securityOverviewConfig } from '../server/utils/security-overview'

const monitor = (id: number, name: string, extra: Partial<{ minScore: number; status: any }> = {}) => ({ id, name, minScore: 60, status: 'up' as const, ...extra })
const report = (monitorId: number, grade: string, score: number, riskLevel: string, extra: Record<string, unknown> = {}) => ({
  monitorId, checkedAt: new Date('2026-12-10T00:00:00Z'), score, grade, riskLevel, findingCount: 3, host: `m${monitorId}.example`, url: null, ...extra,
})

test('overview merges latest report and open findings per monitor and totals by grade', () => {
  const overview = buildSecurityOverview({
    monitors: [monitor(1, 'Alpha'), monitor(2, 'Charlie'), monitor(3, 'Foxtrot'), monitor(4, 'Never scanned')],
    reports: [report(1, 'A', 95, 'low'), report(2, 'C', 65, 'medium'), report(3, 'F', 20, 'critical')],
    findings: [
      { monitorId: 3, severity: 'critical', open: 1, newLast7d: 1 },
      { monitorId: 3, severity: 'high', open: 2, newLast7d: 0 },
      { monitorId: 3, severity: 'medium', open: 4, newLast7d: 2 },
      { monitorId: 2, severity: 'medium', open: 1, newLast7d: 0 },
      { monitorId: 2, severity: 'bogus', open: 9, newLast7d: 0 },
    ],
  })
  assert.deepEqual(overview.totals.byGrade, { A: 1, B: 0, C: 1, D: 0, F: 1 })
  assert.equal(overview.totals.monitors, 4)
  assert.equal(overview.totals.scanned, 3)
  assert.equal(overview.totals.openHigh, 3, 'critical + high only')
  assert.equal(overview.totals.monitorsWithOpenHigh, 1)
  assert.equal(overview.totals.newLast7d, 3)
  const f = overview.monitors.find(row => row.id === 3)!
  assert.deepEqual(f.openBySeverity, { critical: 1, high: 2, medium: 4, low: 0, info: 0 })
  assert.equal(f.openHigh, 3)
  assert.equal(f.host, 'm3.example')
  assert.equal(f.lastScanAt, '2026-12-10T00:00:00.000Z')
  const never = overview.monitors.find(row => row.id === 4)!
  assert.equal(never.grade, null)
  assert.equal(never.score, null)
  assert.equal(never.lastScanAt, null)
  assert.equal(overview.monitors.find(row => row.id === 2)!.openBySeverity.medium, 1, 'unknown severities are ignored')
  assert.equal(overview.truncated, false)
})

test('only-open-high filter and sorting put the worst first', () => {
  const overview = buildSecurityOverview({
    monitors: [monitor(1, 'bravo'), monitor(2, 'Alpha'), monitor(3, 'charlie'), monitor(4, 'delta')],
    reports: [report(1, 'A', 95, 'low'), report(2, 'C', 65, 'medium'), report(3, 'F', 20, 'critical')],
    findings: [{ monitorId: 3, severity: 'high', open: 1, newLast7d: 0 }],
  })
  assert.deepEqual(filterSecurityOverview(overview.monitors, { openHighOnly: true }).map(row => row.id), [3])
  assert.equal(filterSecurityOverview(overview.monitors, {}).length, 4)
  assert.deepEqual(sortSecurityOverview(overview.monitors, 'grade').map(row => row.id), [3, 2, 1, 4], 'F, C, A, then not scanned')
  assert.deepEqual(sortSecurityOverview(overview.monitors, 'risk').map(row => row.id), [3, 2, 1, 4])
  assert.deepEqual(sortSecurityOverview(overview.monitors, 'name').map(row => row.id), [2, 1, 3, 4])
})

test('grade and host normalization', () => {
  assert.equal(normalizeGrade('A+'), 'A')
  assert.equal(normalizeGrade('f'), 'F')
  assert.equal(normalizeGrade('E'), null)
  assert.equal(normalizeGrade(null), null)
  assert.equal(reportHost('', 'https://late.example/path?token=1'), 'late.example')
  assert.equal(reportHost(undefined, 'not a url'), null)
  assert.equal(reportHost(' host.example ', 'https://other.example/'), 'host.example')
})

test('security config: merged type reads the security half, legacy reads the whole body', () => {
  assert.deepEqual(securityOverviewConfig({ type: 'website-security-audit', body: JSON.stringify({ security: { minScore: 80 } }) }), { enabled: true, minScore: 80 })
  assert.deepEqual(securityOverviewConfig({ type: 'website-security-audit', body: JSON.stringify({ security: { enabled: false } }) }), { enabled: false, minScore: 60 })
  assert.deepEqual(securityOverviewConfig({ type: 'security-scan', body: JSON.stringify({ minScore: 50 }) }), { enabled: true, minScore: 50 })
  assert.deepEqual(securityOverviewConfig({ type: 'website-security-audit', body: '{oops' }), { enabled: true, minScore: 60 })
  assert.deepEqual(securityOverviewConfig({ type: 'website-security-audit', body: null }), { enabled: true, minScore: 60 })
})

test('securityOverview scopes the query, skips audit-only monitors and computes status', async () => {
  const now = new Date('2026-12-11T00:00:00Z')
  const calls: any[] = []
  const raw: any[][] = [
    [{ monitorId: 10, checkedAt: now, score: 88, grade: 'B', riskLevel: 'medium', findingCount: 2, host: 'ten.example', url: null }],
    [{ monitorId: 10, severity: 'high', open: 1, newLast7d: 1 }],
  ]
  const db: any = {
    monitor: { findMany: async (args: any) => { calls.push(args); return [
      { id: 10, name: 'Ten', type: 'website-security-audit', active: true, interval: 3600, timeout: 30, workspaceId: 7, environmentId: 8,
        body: JSON.stringify({ security: { minScore: 70 } }), requestSecrets: null, states: [{ status: 0, checkedAt: new Date(now.getTime() - 60_000) }] },
      { id: 11, name: 'Audit only', type: 'website-security-audit', active: true, interval: 3600, timeout: 30, workspaceId: 7, environmentId: 8,
        body: JSON.stringify({ security: { enabled: false } }), requestSecrets: null, states: [] },
      { id: 12, name: 'Paused legacy', type: 'security-scan', active: false, interval: 3600, timeout: 30, workspaceId: 7, environmentId: 8,
        body: null, requestSecrets: null, states: [] },
    ] } },
    $queryRaw: async () => raw.shift() || [],
  }
  const overview = await securityOverview({ workspaceId: 7, environmentId: 8 }, db, now)
  assert.equal(calls[0].where.workspaceId, 7)
  assert.equal(calls[0].where.environmentId, 8)
  assert.deepEqual(calls[0].where.type.in.sort(), ['security-scan', 'website-security-audit'])
  assert.deepEqual(overview.monitors.map(row => row.id), [10, 12])
  const ten = overview.monitors[0]!
  assert.equal(ten.status, 'down')
  assert.equal(ten.minScore, 70)
  assert.equal(ten.grade, 'B')
  assert.equal(ten.openHigh, 1)
  assert.equal(overview.monitors[1]!.status, 'paused')
  assert.equal(overview.totals.monitors, 2)
})

test('securityOverview with no security monitors makes no report queries', async () => {
  let rawCalls = 0
  const db: any = { monitor: { findMany: async () => [] }, $queryRaw: async () => { rawCalls++; return [] } }
  const overview = await securityOverview({ workspaceId: 1, environmentId: 1 }, db)
  assert.equal(rawCalls, 0)
  assert.equal(overview.totals.monitors, 0)
})
