import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planFindingSync, stateKey, triageActive, MAX_TRACKED_FINDINGS, type FindingStateRow } from '../server/services/security-scan/finding-lifecycle'
import { checkSecurityScan } from '../server/services/monitor/checkers/security-scan-checker'
import { evaluateGate } from '../shared/security-gate'
import type { SecurityFinding, SecurityScanReport } from '../shared/types/security-scan'

const finding = (key: string, severity: SecurityFinding['severity'] = 'high', title = key): SecurityFinding => ({
  key, rule: key.split('|')[0]!, category: 'headers', severity, title, detail: '', recommendation: '', location: {}, evidence: {}, cwe: [], refs: [], tags: [],
})
const row = (id: number, key: string, extra: Partial<FindingStateRow> = {}): FindingStateRow =>
  ({ id, key, severity: 'high', title: key, resolvedAt: null, triage: 'open', triageExpiresAt: null, ...extra })

test('對帳：新出現建立、仍在更新、消失標記解決、解決後又出現算重新開啟', () => {
  const existing = [row(1, 'a'), row(2, 'b'), row(3, 'c', { resolvedAt: new Date() }), row(4, 'd', { resolvedAt: new Date() })]
  const plan = planFindingSync(existing, [finding('a'), finding('a'), finding('c'), finding('e', 'low')])
  assert.deepEqual(plan.create.map(item => item.key), ['e'])
  assert.deepEqual(plan.seen.map(item => [item.id, item.reopened, item.changed]), [[1, false, false], [3, true, true]])
  assert.deepEqual(plan.resolve, [2], 'already-resolved d stays resolved, b gets resolved')
  const escalated = planFindingSync([row(1, 'a', { severity: 'medium' })], [finding('a', 'high')])
  assert.equal(escalated.seen[0]!.changed, true, 'severity change is written individually')
})

test('對帳：每個監控最多追蹤 500 筆；太長的 key 改成穩定的規則#雜湊', () => {
  const many = Array.from({ length: MAX_TRACKED_FINDINGS + 20 }, (_, i) => finding(`r|${i}`))
  assert.equal(planFindingSync([], many).create.length, MAX_TRACKED_FINDINGS)
  const long = finding(`headers.x|https://a.example/${'p'.repeat(500)}`)
  assert.match(stateKey(long), /^headers\.x#[0-9a-f]{40}$/)
  assert.equal(stateKey(long), stateKey({ ...long }))
  assert.equal(stateKey(finding('short|1')), 'short|1')
})

test('分流有效期：accepted／false_positive 在到期前有效；open 永遠無效', () => {
  const now = new Date('2026-12-07T00:00:00Z')
  assert.equal(triageActive({ triage: 'accepted', triageExpiresAt: null }, now), true)
  assert.equal(triageActive({ triage: 'false_positive', triageExpiresAt: new Date('2026-12-08T00:00:00Z') }, now), true)
  assert.equal(triageActive({ triage: 'accepted', triageExpiresAt: new Date('2026-12-06T00:00:00Z') }, now), false)
  assert.equal(triageActive({ triage: 'open', triageExpiresAt: null }, now), false)
})

test('閘門：ignoreKeys 只跳過那一筆，同規則的其他位置照擋', () => {
  const findings = [finding('headers.csp|/a'), finding('headers.csp|/b')]
  const gate = evaluateGate(findings, { failOn: 'high', ignoreKeys: ['headers.csp|/a'] })
  assert.equal(gate.passed, false)
  assert.deepEqual(gate.blockingKeys, ['headers.csp|/b'])
  assert.equal(gate.ignored, 1)
})

const scanReport = (findings: SecurityFinding[]): SecurityScanReport => ({
  url: 'https://example.com', finalUrl: 'https://example.com/', host: 'example.com', profile: 'passive', checkedAt: new Date().toISOString(), durationMs: 1,
  score: 90, grade: 'A', riskLevel: 'high', findings,
  fingerprint: { status: 200, title: null, server: null, technologies: [], finalUrl: 'https://example.com/', redirects: 0 },
  warnings: [], limits: { maxProbes: 6, probesUsed: 0, maxFindings: 100 },
} as SecurityScanReport)

test('排程檢查：已分流的發現不擋 failOn、不算新發現；每份報告都對帳', async () => {
  const synced: any[] = []
  const monitor = { id: 7, workspaceId: 1, environmentId: 2, url: 'https://example.com', body: JSON.stringify({ minScore: 50, failOn: 'high', alertOnNew: true }) }
  const accepted = finding('headers.csp|/a', 'high', 'CSP missing')
  const deps = (triaged: string[]) => ({
    scan: async () => scanReport([accepted]),
    loadPrevious: async () => ({ findings: [] }),
    loadTriaged: async () => new Set(triaged),
    syncFindings: async (m: any, r: any) => { synced.push([m, r.findings.length]) },
  })
  const blocked = await checkSecurityScan(monitor, Date.now(), undefined, deps([]))
  assert.equal(blocked.status, 0)
  const ok = await checkSecurityScan(monitor, Date.now(), undefined, deps([stateKey(accepted)]))
  assert.equal(ok.status, 1, ok.msg)
  assert.match(ok.msg, /1 accepted/)
  assert.deepEqual(synced[0], [{ id: 7, workspaceId: 1, environmentId: 2 }, 1])
  const trial = await checkSecurityScan({ ...monitor, includeTrialResponse: true }, Date.now(), undefined, deps([]))
  assert.equal(synced.length, 2, 'trial runs do not touch the lifecycle')
  assert.equal(trial.status, 0)
})
