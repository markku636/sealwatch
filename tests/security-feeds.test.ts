import { test } from 'node:test'
import assert from 'node:assert/strict'
import { securityRuleSchema } from '../server/utils/security-rule-input'
import { parseKevFeed, parseNvdFeed, parseGithubFeed, parseOsvFeed, FEED_SOURCES } from '../server/services/security-scan/feeds'

test('all five open-source sources are declared and free to use', () => {
  assert.deepEqual([...FEED_SOURCES], ['CISA KEV', 'OSV', 'NVD API 2.0', 'GitHub Advisory', 'OWASP Top 10'])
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
