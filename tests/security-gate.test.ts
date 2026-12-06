import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluateBatchGate, evaluateGate, toSarif } from '../shared/security-gate'

const f = (key: string, rule: string, severity: any) => ({ key, rule, severity })

test('CI 閘門：門檻以上才擋，可忽略已接受的規則', () => {
  const findings = [f('a', 'headers.csp.missing', 'medium'), f('b', 'tls.legacy', 'high'), f('c', 'info.server', 'info')]
  const high = evaluateGate(findings, { failOn: 'high' })
  assert.equal(high.passed, false)
  assert.deepEqual(high.blockingKeys, ['b'])
  assert.equal(high.blocking.high, 1)
  assert.equal(evaluateGate(findings, { failOn: 'critical' }).passed, true)
  const medium = evaluateGate(findings, { failOn: 'medium', ignoreRules: ['headers.csp.missing', 'tls.legacy'] })
  assert.equal(medium.passed, true)
  assert.equal(medium.ignored, 2)
  assert.equal(evaluateGate([], { failOn: 'info' }).passed, true)
})

test('批次閘門：最高風險達門檻或掃描失敗的站不通過', () => {
  const rows = [{ url: 'https://a', status: 'ok', riskLevel: 'low' }, { url: 'https://b', status: 'ok', riskLevel: 'high' }, { url: 'https://c', status: 'error', riskLevel: null }]
  assert.deepEqual(evaluateBatchGate(rows, 'high'), { passed: false, failOn: 'high', failing: ['https://b', 'https://c'] })
  assert.deepEqual(evaluateBatchGate(rows, 'critical', false).failing, [])
  assert.deepEqual(evaluateBatchGate([{ url: 'https://d', status: 'ok', riskLevel: 'none' }], 'info').failing, [])
})

test('SARIF 2.1.0：規則去重、等級對應、帶 security-severity 與位置', () => {
  const finding = (key: string, rule: string, severity: any, url?: string) => ({ key, rule, severity, category: 'headers', title: `T ${rule}`, detail: 'd', recommendation: 'r', location: url ? { url } : {}, evidence: {}, cwe: ['CWE-693'], refs: ['https://owasp.org/x'], tags: [] })
  const report: any = { url: 'https://ex.test', finalUrl: 'https://ex.test/', checkedAt: '2026-12-06T00:00:00Z', score: 70, grade: 'C', profile: 'passive',
    findings: [finding('1', 'headers.csp.missing', 'medium'), finding('2', 'headers.csp.missing', 'medium', 'https://ex.test/a'), finding('3', 'tls.legacy', 'critical')] }
  const sarif: any = toSarif(report)
  assert.equal(sarif.version, '2.1.0')
  const run = sarif.runs[0]
  assert.equal(run.tool.driver.rules.length, 2)
  assert.deepEqual(run.results.map((r: any) => r.level), ['warning', 'warning', 'error'])
  assert.equal(run.results[0].locations[0].physicalLocation.artifactLocation.uri, 'https://ex.test/')
  assert.equal(run.results[1].locations[0].physicalLocation.artifactLocation.uri, 'https://ex.test/a')
  assert.equal(run.tool.driver.rules[1].properties['security-severity'], '9.5')
  assert.ok(run.tool.driver.rules[0].properties.tags.includes('external/cwe/cwe-693'))
  assert.equal(run.results[2].partialFingerprints.sealwatchKey, '3')
})

test('P7-S10：SARIF 規則帶 OWASP Top 10 2021 標籤（推定的另標）', () => {
  const finding = (rule: string, cwe: string[], category: string) => ({ key: rule, rule, severity: 'medium', category, title: rule, detail: '', recommendation: '', location: {}, evidence: {}, cwe, refs: [], tags: [] })
  const sarif: any = toSarif({ url: 'https://x', finalUrl: 'https://x', checkedAt: '', score: 0, grade: 'F', profile: 'passive',
    findings: [finding('tls.weak', ['CWE-327'], 'tls'), finding('headers.csp', ['CWE-693'], 'headers')] } as any)
  const tags = sarif.runs[0].tool.driver.rules.map((r: any) => r.properties.tags.filter((t: string) => t.startsWith('owasp')))
  assert.deepEqual(tags, [['owasp-top10-2021/a02'], ['owasp-top10-2021/a05-inferred']])
})
