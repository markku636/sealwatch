import { test } from 'node:test'
import assert from 'node:assert/strict'
// 純函式：不載入 Nitro runtime、DB。
import { ruleFindings } from '../server/services/security-scan/scan'
import { cveIdsOf, knownExploitedCves, kevSeverity, loadWorkspaceRules, MAX_SCAN_RULES } from '../server/services/security-scan/rules'
import type { SecurityRule } from '../shared/types/security-scan'

function rule(overrides: Partial<SecurityRule>): SecurityRule {
  return { key: 'k', source: 'NVD', sourceUrl: '', product: 'p', signature: 'x', severity: 'medium', title: 't', detail: 'd', recommendation: 'r', refs: [], cwe: [], ...overrides }
}
const page = (body: string, headers: Record<string, string> = {}) => ({ status: 200, headers, body, elapsed: 1, finalUrl: 'https://e.example/', tlsInfo: null, redirectChain: [] })

test('從 key、連結、參考與標題抓出 CVE 編號（去重、大寫）', () => {
  assert.deepEqual(cveIdsOf(rule({ key: 'nvd-cve-2021-44228', sourceUrl: 'https://nvd.nist.gov/vuln/detail/CVE-2021-44228', refs: ['x CVE-2021-45046'], title: 'Log4Shell' })).sort(), ['CVE-2021-44228', 'CVE-2021-45046'])
})

test('KEV：同一 CVE 的 NVD 規則也標 known-exploited，嚴重度至少 high，排在同級前面', () => {
  const rules = [
    rule({ key: 'nvd-a', source: 'NVD', signature: 'Apache/2.4.49', severity: 'medium', sourceUrl: 'https://nvd.nist.gov/vuln/detail/CVE-2021-41773' }),
    rule({ key: 'kev-a', source: 'CISA KEV', signature: 'never-matches', severity: 'high', refs: ['https://www.cisa.gov/known-exploited-vulnerabilities-catalog?search=CVE-2021-41773'] }),
    rule({ key: 'nvd-b', source: 'NVD', signature: 'jquery', severity: 'medium', sourceUrl: 'https://nvd.nist.gov/vuln/detail/CVE-2020-11022' }),
  ]
  assert.ok(knownExploitedCves(rules).has('CVE-2021-41773'))
  const findings = ruleFindings(page('<script src="/jquery.js"></script>', { server: 'Apache/2.4.49 (Unix)' }), rules, 'https://e.example/')
  const apache = findings.find(f => f.rule === 'vuln.nvd-a')!
  assert.equal(apache.severity, 'high', 'medium → high')
  assert.ok(apache.tags.includes('known-exploited'))
  assert.equal(apache.evidence.knownExploited, true)
  const jquery = findings.find(f => f.rule === 'vuln.nvd-b')!
  assert.equal(jquery.severity, 'medium')
  assert.ok(!jquery.tags.includes('known-exploited'))
  assert.equal(kevSeverity('critical'), 'critical')
})

test('不再只看前 100 筆規則', () => {
  const rules = Array.from({ length: 150 }, (_, i) => rule({ key: `r${i}`, signature: `sig-${i}-marker` }))
  const findings = ruleFindings(page('body sig-149-marker'), rules, 'https://e.example/')
  assert.deepEqual(findings.map(f => f.rule), ['vuln.r149'])
})

test('讀取工作區規則：只讀啟用、上限 MAX_SCAN_RULES；讀取失敗回空陣列', async () => {
  let args: any
  const rows = await loadWorkspaceRules(7, { securityRule: { findMany: async (a: any) => { args = a; return [{ key: 'a', source: 'NVD', sourceUrl: '', product: 'p', signature: 's', maxVersion: null, severity: 'low', title: 't', detail: 'd', recommendation: 'r', refs: ['x'], cwe: 'bad', active: true }] } } })
  assert.deepEqual(args.where, { workspaceId: 7, active: true })
  assert.equal(args.take, MAX_SCAN_RULES)
  assert.deepEqual(rows[0]!.refs, ['x'])
  assert.deepEqual(rows[0]!.cwe, [])
  assert.equal('maxVersion' in rows[0]!, false)
  assert.deepEqual(await loadWorkspaceRules(7, { securityRule: { findMany: async () => { throw new Error('db down') } } }), [])
})
