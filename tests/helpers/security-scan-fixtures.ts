// /security-scan 版面測試的資料：有多筆歷史報告的安全掃描監控、幾十筆規則庫規則。
// 刻意塞長字串（很長的監控名稱、規則 key、title、signature、網址），跑版多半是它們撐出來的。
// 只寫整合 harness 每次建立的隔離 DB。
import { request, data, prisma, type Identity, type Scope } from './http'

export interface ScanFixtures { monitorId: number; otherMonitorId: number }

const LONG_RULE = 'headers.content-security-policy.unsafe-inline-script-src-allows-arbitrary-inline-javascript-execution'
const LONG_VULN = 'vulnerability-db.nvd-cve-2024-12345678-wordpress-plugin-woocommerce-payments-gateway-extension'

function finding(rule: string, title: string, severity: string) {
  return { key: `${rule}|https://shop.example.com/|`, rule, title, severity, category: rule.startsWith('vulnerability') ? 'vulnerabilities' : 'headers', detail: `${title}.`,
    recommendation: 'Set the header at the web server.', location: { url: 'https://shop.example.com/checkout/payment/confirm?session=abcdef0123456789abcdef0123456789' },
    evidence: {}, cwe: ['CWE-693'], refs: [], tags: [] }
}

export async function seedScanPage(identity: Identity, scope: Scope): Promise<ScanFixtures> {
  const monitorId = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {
    name: '正式環境電商結帳網站與會員中心安全掃描（每日排程，含付款頁與會員登入頁）', type: 'security-scan', url: 'https://shop.example.com/', active: true, interval: 86400,
  }))).data.id as number
  const otherMonitorId = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {
    name: 'Marketing site', type: 'security-scan', url: 'https://www.example.com/', active: true, interval: 3600,
  }))).data.id as number
  const now = Date.now()
  const all = [
    finding('headers.csp.missing', 'Content-Security-Policy is missing', 'medium'),
    finding('cookies.attributes', 'Session cookie without Secure', 'high'),
    finding(LONG_RULE, 'CSP allows inline scripts', 'medium'),
    finding('headers.hsts.short', 'HSTS max-age is short', 'low'),
    finding(LONG_VULN, 'WooCommerce Payments gateway is vulnerable (CVE-2024-12345678)', 'critical'),
    finding('exposure.server-banner', 'Server banner reveals version', 'info'),
  ]
  const reports = [
    { at: 6, findings: all.slice(0, 2), score: 80 }, { at: 5, findings: all.slice(0, 3), score: 74 }, { at: 4, findings: all.slice(1, 4), score: 70 },
    { at: 3, findings: all.slice(0, 4), score: 66 }, { at: 2, findings: [all[0]!, all[2]!, all[3]!], score: 72 }, { at: 1, findings: all, score: 51 },
  ]
  const grade = (score: number) => score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F'
  const risk = (findings: any[]) => findings.some(f => f.severity === 'critical') ? 'critical' : findings.some(f => f.severity === 'high') ? 'high' : 'medium'
  await prisma.visualCheckArtifact.createMany({ data: reports.map(item => ({
    monitorId, viewportLabel: 'security-report', checkedAt: new Date(now - item.at * 86400_000), status: 1,
    metrics: { url: 'https://shop.example.com/', finalUrl: 'https://shop.example.com/', host: 'shop.example.com', profile: 'passive', checkedAt: new Date(now - item.at * 86400_000).toISOString(), durationMs: 1300,
      score: item.score, grade: grade(item.score), riskLevel: risk(item.findings), findings: item.findings,
      fingerprint: { status: 200, title: null, server: null, technologies: [], finalUrl: 'https://shop.example.com/', redirects: 0 }, warnings: [], limits: { maxProbes: 6, probesUsed: 0, maxFindings: 100 } },
  })) })
  await prisma.monitor.updateMany({ where: { id: { in: [monitorId, otherMonitorId] } }, data: { nextCheckAt: new Date(now + 6 * 3600_000) } })

  const sources = ['NVD', 'OWASP', 'CISA KEV', 'GitHub Advisory', 'OSV', 'Custom']
  const severities = ['critical', 'high', 'medium', 'low', 'info']
  await prisma.securityRule.createMany({ data: Array.from({ length: 36 }, (_, i) => {
    const long = i % 4 === 0
    return {
      workspaceId: scope.workspaceId,
      key: long ? `nvd-cve-2024-${100000 + i}-woocommerce-payments-gateway-extension-for-wordpress-${i}` : `rule-${i}`,
      source: sources[i % sources.length]!,
      sourceUrl: long ? `https://nvd.nist.gov/vuln/detail/CVE-2024-${100000 + i}?utm_source=sealwatch&utm_medium=vulnerability-database&utm_campaign=very-long-tracking-parameter-${i}` : 'https://nvd.nist.gov/',
      product: long ? 'WooCommerce Payments – Fully integrated payment solution for WooCommerce stores' : `jquery-${i}`,
      signature: long ? `woocommerce-payments-gateway-extension-for-wordpress-checkout-blocks-and-express-payment-buttons-${i}` : `jquery-${i}`,
      maxVersion: i % 3 ? `3.${i}.1` : null,
      severity: severities[i % severities.length]!,
      title: long ? 'WooCommerce Payments allows unauthenticated attackers to impersonate any user, including administrators, through a crafted request header (authentication bypass)' : `jQuery ${i} XSS`,
      detail: 'detail', recommendation: 'Upgrade.', refs: [], cwe: [], active: i % 5 !== 0,
    }
  }) })
  return { monitorId, otherMonitorId }
}
