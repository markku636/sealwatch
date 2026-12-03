import { test } from 'node:test'
import assert from 'node:assert/strict'
import { securityRuleSchema } from '../server/utils/security-rule-input'
import { parseKevFeed, parseNvdFeed, parseGithubFeed, parseOsvFeed, parseEuvdFeed, parseCirclFeed, fetchEpssScores, FEED_SOURCES } from '../server/services/security-scan/feeds'

test('all open-source sources are declared and free to use', () => {
  assert.deepEqual([...FEED_SOURCES], ['CISA KEV', 'OSV', 'NVD API 2.0', 'GitHub Advisory', 'OWASP Top 10', 'EUVD', 'CIRCL'])
})

test('CISA KEV entries become sourced critical rules', () => {
  const rules = parseKevFeed({ vulnerabilities: [{
    cveID: 'CVE-2024-0001', vendorProject: 'Acme', product: 'Acme Widget',
    vulnerabilityName: 'Acme Widget remote code execution', notes: 'Exploited in the wild',
    dateAdded: '2024-01-01', dueDate: '2024-01-15', cwes: ['CWE-79'],
  }] })
  assert.equal(rules.length, 1)
  assert.equal(rules[0]!.source, 'CISA KEV')
  assert.equal(rules[0]!.severity, 'critical')
  assert.equal(rules[0]!.signature, 'acme-widget')
  assert.deepEqual(rules[0]!.cwe, ['CWE-79'])
  assert.ok(rules[0]!.refs.some(ref => ref.includes('CVE-2024-0001')))
  assert.equal(securityRuleSchema.safeParse(rules[0]).success, true)
})

test('NVD entries derive product and bounded version from CPE data', () => {
  const rules = parseNvdFeed({ vulnerabilities: [{
    cve: {
      id: 'CVE-2024-0002',
      descriptions: [{ lang: 'en', value: 'Acme Widget vulnerability' }],
      metrics: { cvssMetricV31: [{ cvssData: { baseSeverity: 'HIGH' } }] },
      configurations: [{ nodes: [{ cpeMatch: [{ criteria: 'cpe:2.3:a:acme:widget:*:*:*:*:*:*:*:*', versionEndExcluding: '2.1.0' }] }] }],
    },
  }] })
  assert.equal(rules.length, 1)
  assert.equal(rules[0]!.source, 'NVD')
  assert.equal(rules[0]!.signature, 'widget')
  assert.equal(rules[0]!.maxVersion, '2.1.0')
  assert.equal(rules[0]!.severity, 'high')
  assert.equal(securityRuleSchema.safeParse(rules[0]).success, true)
})

test('GitHub Advisory and OSV entries are normalized with safe version bounds', () => {
  const gh = parseGithubFeed([{
    ghsa_id: 'GHSA-xxxx-yyyy-zzzz', cve_id: 'CVE-2024-0003', summary: 'Widget issue',
    severity: 'MODERATE', html_url: 'https://github.com/advisories/GHSA-xxxx-yyyy-zzzz',
    vulnerabilities: [{ package: { name: 'widget' }, vulnerable_version_range: '< 3.5.1' }],
  }])
  assert.equal(gh[0]!.source, 'GitHub Advisory')
  assert.equal(gh[0]!.signature, 'widget')
  assert.equal(gh[0]!.maxVersion, '3.5.1')

  const osv = parseOsvFeed([{ vulns: [{
    id: 'GHSA-aaaa-bbbb-cccc', summary: 'Widget issue', details: 'Unsafe widget',
    affected: [{ package: { name: 'widget' }, ranges: [{ events: [{ introduced: '0' }, { fixed: '4.0.2' }] }] }],
    references: [{ url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc' }],
  }] }])
  assert.equal(osv[0]!.source, 'OSV')
  assert.equal(osv[0]!.maxVersion, '4.0.2')
  assert.equal(securityRuleSchema.safeParse(gh[0]).success, true)
  assert.equal(securityRuleSchema.safeParse(osv[0]).success, true)
})

test('EUVD and CIRCL free feeds become bounded, sourced rules', () => {
  const euvd = parseEuvdFeed([{
    id: 'EUVD-2026-0001', enisaIdVendor: 'acme-widget', baseScore: 9.1,
    description: 'Acme widget remote code execution', aliases: ['CVE-2026-0001'],
    references: ['https://example.com/advisory'],
  }])
  assert.equal(euvd.length, 1)
  assert.equal(euvd[0]!.source, 'EUVD')
  assert.equal(euvd[0]!.severity, 'critical')
  assert.equal(euvd[0]!.signature, 'cve-2026-0001')
  assert.ok(euvd[0]!.sourceUrl.includes('EUVD-2026-0001'))
  assert.equal(securityRuleSchema.safeParse(euvd[0]).success, true)

  const circl = parseCirclFeed([{
    id: 'PYSEC-2026-1', aliases: ['CVE-2026-0002'],
    details: 'Unsafe widget deserialization',
    severity: 'HIGH',
    affected: [{ package: { name: 'widget' }, ranges: [{ events: [{ introduced: '0' }, { fixed: '2.0.1' }] }] }],
    references: ['https://example.com/cve'],
  }])
  assert.equal(circl.length, 1)
  assert.equal(circl[0]!.source, 'CIRCL')
  assert.equal(circl[0]!.signature, 'widget')
  assert.equal(circl[0]!.maxVersion, '2.0.1')
  assert.ok(circl[0]!.refs.some(ref => ref.includes('CVE-2026-0002')))
  assert.equal(securityRuleSchema.safeParse(circl[0]).success, true)
})

test('EPSS scores are bounded, valid-only and free to query', async () => {
  const scores = await fetchEpssScores(['CVE-2024-7952', 'not-a-cve', 'CVE-2024-7952'])
  const entry = scores['CVE-2024-7952']
  assert.ok(entry, 'known CVE returns a score')
  assert.ok(entry.epss >= 0 && entry.epss <= 1)
  assert.ok(entry.percentile >= 0 && entry.percentile <= 1)
  assert.equal(scores['not-a-cve'], undefined, 'invalid CVE is filtered')
})
