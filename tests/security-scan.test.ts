import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AuditFetchResult, AuditFetcher } from '../server/services/site-audit/audit'
import { runSecurityScan, scoreFindings, resolveAuditFetcher, SEVERITY_RANK, matchRuleSignature } from '../server/services/security-scan/scan'
import { defaultAuditFetcher } from '../server/services/site-audit/audit'
import type { SecurityFinding } from '../shared/types/security-scan'
import { lookup, resolveMx, resolveTxt } from 'node:dns/promises'

const secureHeaders = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'content-security-policy': "default-src 'self'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), geolocation=()',
}

function page(overrides: Partial<AuditFetchResult> = {}): AuditFetchResult {
  return {
    status: 200, headers: { ...secureHeaders }, body: '<html lang="en"><head><title>Demo</title></head><body>ok</body></html>',
    elapsed: 12, finalUrl: 'https://example.com/', tlsInfo: null, redirectChain: [],
    ...overrides,
  }
}

const fakeLookup = (async () => [{ address: '93.184.216.34', family: 4 }]) as unknown as typeof lookup
const noTxt = (async () => { throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' }) }) as unknown as typeof resolveTxt
const noLegacyTls = async () => ({ legacy: false, errors: [] })
const withMx = (async () => [{ exchange: 'mail.example.com', priority: 10 }]) as unknown as typeof resolveMx
const fakeTxt = (records: Record<string, string[]>) => (async (name: string) => {
  if (!records[name]) throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' })
  return records[name]!.map(value => [value])
}) as unknown as typeof resolveTxt

function finding(rule: string, severity: SecurityFinding['severity']): SecurityFinding {
  return {
    key: rule, rule, category: 'headers', severity, title: rule, detail: '', recommendation: '',
    location: { url: 'https://example.com/' }, evidence: {}, cwe: [], refs: [], tags: [],
  }
}

test('被動掃描：缺少標頭與 DMARC 會產生 finding，分數低於 100 且微調項目為 info/low', async () => {
  const fetcher: AuditFetcher = async () => page({ headers: { 'content-type': 'text/html' } })
  const report = await runSecurityScan({ url: 'https://example.com/' }, {
    fetcher, lookupFn: fakeLookup, resolveTxtFn: noTxt, resolveMxFn: withMx, tlsProber: noLegacyTls,
  })
  assert.equal(report.profile, 'passive')
  assert.ok(report.score < 100)
  assert.ok(report.findings.some(f => f.rule === 'headers.csp.missing'))
  assert.ok(report.findings.some(f => f.rule === 'dns.dmarc.missing'))
  assert.ok(report.warnings.some(w => w.startsWith('EXPOSURE_SKIPPED')))
  assert.equal(report.limits.probesUsed, 0)
  assert.equal(report.findings[0]!.severity, 'medium')
  // 依嚴重度排序
  for (let i = 1; i < report.findings.length; i++) {
    assert.ok(SEVERITY_RANK[report.findings[i - 1]!.severity] >= SEVERITY_RANK[report.findings[i]!.severity])
  }
})

test('未驗證擁有權時 active_light 自動降級，不送出探測請求', async () => {
  const calls: string[] = []
  const fetcher: AuditFetcher = async (url, method) => { calls.push(`${method} ${url}`); return page() }
  const report = await runSecurityScan({ url: 'https://example.com/', profile: 'active_light' }, {
    fetcher, lookupFn: fakeLookup, resolveTxtFn: noTxt, resolveMxFn: withMx, tlsProber: noLegacyTls,
  })
  assert.equal(report.profile, 'passive')
  assert.equal(report.limits.probesUsed, 0)
  assert.ok(report.warnings.some(w => w.startsWith('OWNERSHIP_UNVERIFIED')))
  assert.ok(!calls.some(call => call.includes('/.env')))
})

test('已驗證擁有權才跑 active_light 探測，且只送出允許的少數路徑', async () => {
  const calls: string[] = []
  const fetcher: AuditFetcher = async (url, method) => {
    calls.push(`${method} ${url}`)
    if (url.includes('/.env')) return page({ status: 200, headers: { 'content-type': 'text/plain' }, body: '' })
    return page({ status: 404, headers: { 'content-type': 'text/html' }, body: '' })
  }
  const report = await runSecurityScan({ url: 'https://example.com/', profile: 'active_light', maxProbes: 2 }, {
    fetcher, lookupFn: fakeLookup, resolveTxtFn: noTxt, resolveMxFn: withMx, tlsProber: noLegacyTls,
    verifyOwnership: async () => true,
  })
  assert.equal(report.profile, 'active_light')
  assert.equal(report.limits.probesUsed, 2)
  assert.ok(report.findings.some(f => f.rule === 'exposure._env'))
  assert.equal(calls.filter(call => call.startsWith('HEAD')).length, 2)
})

test('SSRF：私人／metadata 位址在送出任何請求前就被擋下', async () => {
  let called = false
  const fetcher: AuditFetcher = async () => { called = true; return page() }
  const privateLookup = (async () => [{ address: '127.0.0.1', family: 4 }]) as unknown as typeof lookup
  await assert.rejects(runSecurityScan({ url: 'http://example.com/' }, {
    fetcher, lookupFn: privateLookup, resolveTxtFn: noTxt, resolveMxFn: withMx, tlsProber: noLegacyTls,
  }), /DESTINATION_DENIED/)
  assert.equal(called, false)
})

test('TLS 過期為 critical，即將過期為 high；jQuery 舊版有 CVE 參考', async () => {
  const tls = {
    valid: false, issuer: 'Demo CA', subject: 'CN=example.com',
    validFrom: new Date('2020-01-01'), validTo: new Date('2020-02-01'), daysRemaining: -2000,
    fingerprint: 'aa', serialNumber: 'bb', subjectAltName: ['example.com'],
  }
  const report = await runSecurityScan({
    url: 'https://example.com/',
    categories: { dns: false },
  }, {
    fetcher: async () => page({
      tlsInfo: tls,
      body: '<html><script src="/jquery-3.4.1.min.js"></script></html>',
    }),
    lookupFn: fakeLookup, resolveTxtFn: noTxt, resolveMxFn: withMx, tlsProber: noLegacyTls,
  })
  assert.equal(report.findings.find(f => f.rule === 'tls.cert.expired')?.severity, 'critical')
  const jquery = report.findings.find(f => f.rule === 'fingerprint.jquery.outdated')
  assert.equal(jquery?.severity, 'high')
  assert.ok(jquery?.refs.some(ref => ref.includes('CVE-2020-11022')))
  assert.equal(report.riskLevel, 'critical')
})

test('沒有 MX 的網站不誤報缺 SPF／DMARC', async () => {
  const noMx = (async () => []) as unknown as typeof resolveMx
  const report = await runSecurityScan({ url: 'https://example.com/' }, {
    fetcher: async () => page(), lookupFn: fakeLookup, resolveTxtFn: noTxt,
    resolveMxFn: noMx, tlsProber: noLegacyTls,
  })
  assert.ok(!report.findings.some(f => f.rule === 'dns.spf.missing'))
  assert.ok(!report.findings.some(f => f.rule === 'dns.dmarc.missing'))
  assert.ok(report.warnings.some(w => w.startsWith('DNS_MAIL_SKIPPED')))
})

test('DNS 已有 SPF/DMARC 時不產生相對應 finding', async () => {
  const report = await runSecurityScan({ url: 'https://example.com/' }, {
    fetcher: async () => page(), lookupFn: fakeLookup,
    resolveTxtFn: fakeTxt({ 'example.com': ['v=spf1 -all'], '_dmarc.example.com': ['v=DMARC1; p=reject'] }), resolveMxFn: withMx, tlsProber: noLegacyTls,
  })
  assert.ok(!report.findings.some(f => f.rule === 'dns.spf.missing'))
  assert.ok(!report.findings.some(f => f.rule === 'dns.dmarc.missing'))
})

test('categories 可關閉整類檢查', async () => {
  const report = await runSecurityScan({
    url: 'https://example.com/',
    categories: { headers: false, cookies: false, tls: false, dns: false, fingerprint: false, redirect: false, exposure: false },
  }, { fetcher: async () => page({ headers: {} }), lookupFn: fakeLookup, resolveTxtFn: noTxt, resolveMxFn: withMx, tlsProber: noLegacyTls })
  assert.deepEqual(report.findings, [])
  assert.equal(report.score, 100)
  assert.equal(report.grade, 'A')
})

test('沒有注入 fetcher 時使用真正的 site-audit fetcher（避免 NO_FETCHER 空報告）', () => {
  assert.equal(resolveAuditFetcher({}), defaultAuditFetcher)
  const injected: AuditFetcher = async () => page()
  assert.equal(resolveAuditFetcher({ fetcher: injected }), injected)
})

test('TLS 探測到舊協定時給 high finding，modern 時不給', async () => {
  const legacy = await runSecurityScan({ url: 'https://example.com/', categories: { dns: false } }, {
    fetcher: async () => page(), lookupFn: fakeLookup, resolveTxtFn: noTxt,
    tlsProber: async () => ({ legacy: true, errors: [] }),
  })
  const finding = legacy.findings.find(f => f.rule === 'tls.protocol.legacy')
  assert.equal(finding?.severity, 'high')
  assert.ok(finding?.refs.some(ref => ref.includes('rfc8996')))
  const modern = await runSecurityScan({ url: 'https://example.com/', categories: { dns: false } }, {
    fetcher: async () => page(), lookupFn: fakeLookup, resolveTxtFn: noTxt, resolveMxFn: withMx, tlsProber: noLegacyTls,
  })
  assert.ok(!modern.findings.some(f => f.rule === 'tls.protocol.legacy'))
})

test('SameSite=None 但沒有 Secure 的 cookie 單獨列為 high', async () => {
  const report = await runSecurityScan({ url: 'https://example.com/', categories: { dns: false, tls: false } }, {
    fetcher: async () => page({
      headers: { ...secureHeaders, 'set-cookie': 'session=abc; Path=/; HttpOnly; SameSite=None' },
    }),
    lookupFn: fakeLookup, resolveTxtFn: noTxt, resolveMxFn: withMx, tlsProber: noLegacyTls,
  })
  const finding = report.findings.find(f => f.rule === 'cookies.samesite_none_without_secure')
  assert.equal(finding?.severity, 'high')
  assert.equal(finding?.location.param, 'session')
})

test('matchRuleSignature 共用安全比對邏輯且阻擋規則提供的正則', () => {
  const base = { signature: 'jquery', maxVersion: '3.5.1', active: true }
  assert.deepEqual(matchRuleSignature(base, 'jquery 3.5.1 detected'), { matched: true, version: '3.5.1', reason: 'Signature and version matched' })
  assert.equal(matchRuleSignature(base, 'jquery 3.6.0 detected').matched, false)
  assert.equal(matchRuleSignature(base, 'no match here').matched, false)
  assert.equal(matchRuleSignature({ ...base, active: false }, 'jquery 3.5.1').matched, false)
  const regexRule = { signature: '.*', maxVersion: '3.5.1', active: true }
  assert.equal(matchRuleSignature(regexRule, 'jquery 3.5.1').matched, false)
  const anyVersion = { signature: 'jquery', active: true }
  assert.deepEqual(matchRuleSignature(anyVersion, 'JQUERY loaded'), { matched: true, reason: 'Signature matched' })
})

test('matchRuleSignature 只認獨立的字、版本要緊接簽章（短套件名不再命中一般單字）', () => {
  const tar = { signature: 'tar', maxVersion: '6.2.1', active: true }
  assert.equal(matchRuleSignature(tar, 'Get started with our eSIM. Target 120 countries, 4.9 stars').matched, false)
  assert.equal(matchRuleSignature({ signature: 'tar', active: true }, 'start target star').matched, false)
  assert.equal(matchRuleSignature(tar, 'download archive.tar.gz 1.2').matched, false)
  assert.deepEqual(matchRuleSignature(tar, 'node-tar 6.1.0').version, '6.1.0')
  const jq = { signature: 'jquery', maxVersion: '3.5.1', active: true }
  for (const sample of ['jquery-3.4.1.min.js', '/jquery/3.4.1/', 'jQuery v3.4.1', 'jquery@3.4.1']) assert.equal(matchRuleSignature(jq, sample).version, '3.4.1', sample)
  assert.equal(matchRuleSignature(jq, 'jquery is used on 2026-12-11 page 3.4').matched, false)
  assert.equal(matchRuleSignature({ signature: 'Apache/2.4.49', active: true }, 'Server: Apache/2.4.49 (Unix)').matched, true)
})

test('scoreFindings 依嚴重度扣分並給風險等級', () => {
  const clean = scoreFindings([])
  assert.deepEqual(clean, { score: 100, grade: 'A', riskLevel: 'none' })
  const risky = scoreFindings([finding('a', 'critical'), finding('b', 'high'), finding('c', 'low')])
  assert.equal(risky.score, 54)
  assert.equal(risky.grade, 'D')
  assert.equal(risky.riskLevel, 'critical')
})

const quietDeps = { lookupFn: fakeLookup, resolveTxtFn: noTxt, resolveMxFn: withMx, tlsProber: noLegacyTls }
async function scanHeaders(headers: Record<string, string>, extra: Partial<AuditFetchResult> = {}) {
  return runSecurityScan({ url: 'https://example.com/' }, { ...quietDeps, fetcher: async () => page({ headers, ...extra }) })
}

test('I4：HSTS 細項——沒有 includeSubDomains 報 low；符合 preload 條件時兩條都不報', async () => {
  const noSub = await scanHeaders({ ...secureHeaders, 'strict-transport-security': 'max-age=63072000' })
  assert.equal(noSub.findings.find(f => f.rule === 'headers.hsts.no_subdomains')?.severity, 'low')
  const preloadGap = noSub.findings.find(f => f.rule === 'headers.hsts.not_preload_ready')
  assert.equal(preloadGap?.severity, 'info')
  assert.match(preloadGap!.detail, /includeSubDomains/)
  assert.match(preloadGap!.detail, /preload/)

  const ready = await scanHeaders({ ...secureHeaders, 'strict-transport-security': 'max-age=63072000; includeSubDomains; preload' })
  assert.ok(!ready.findings.some(f => f.rule.startsWith('headers.hsts.')))

  const shortAge = await scanHeaders({ ...secureHeaders, 'strict-transport-security': 'max-age=20000000; includeSubDomains; preload' })
  assert.match(shortAge.findings.find(f => f.rule === 'headers.hsts.not_preload_ready')!.detail, /max-age/)
  assert.ok(!shortAge.findings.some(f => f.rule === 'headers.hsts.no_subdomains'))

  const noHsts = await scanHeaders(Object.fromEntries(Object.entries(secureHeaders).filter(([name]) => name !== 'strict-transport-security')))
  assert.ok(!noHsts.findings.some(f => f.rule.startsWith('headers.hsts.')), '沒有 HSTS 時不另報細項（既有的缺標頭規則負責）')
})

test('I4：CORS——* 或 null 搭配 credentials 才報 medium；單獨 * 不報', async () => {
  const star = await scanHeaders({ ...secureHeaders, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Credentials': 'true' })
  assert.equal(star.findings.find(f => f.rule === 'headers.cors.permissive')?.severity, 'medium')
  const nullOrigin = await scanHeaders({ ...secureHeaders, 'access-control-allow-origin': 'null', 'access-control-allow-credentials': 'TRUE' })
  assert.ok(nullOrigin.findings.some(f => f.rule === 'headers.cors.permissive'))
  const publicApi = await scanHeaders({ ...secureHeaders, 'access-control-allow-origin': '*' })
  assert.ok(!publicApi.findings.some(f => f.rule === 'headers.cors.permissive'))
  const specific = await scanHeaders({ ...secureHeaders, 'access-control-allow-origin': 'https://app.example.com', 'access-control-allow-credentials': 'true' })
  assert.ok(!specific.findings.some(f => f.rule === 'headers.cors.permissive'))
})

test('I4：COOP／CORP 缺少只報 info（不扣分）；X-XSS-Protection 開著報 info、設 0 不報', async () => {
  const bare = await scanHeaders(secureHeaders)
  for (const rule of ['headers.coop.missing', 'headers.corp.missing']) assert.equal(bare.findings.find(f => f.rule === rule)?.severity, 'info')
  const present = await scanHeaders({ ...secureHeaders, 'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin' })
  assert.ok(!present.findings.some(f => f.rule === 'headers.coop.missing' || f.rule === 'headers.corp.missing'))

  const legacy = await scanHeaders({ ...secureHeaders, 'x-xss-protection': '1; mode=block' })
  assert.equal(legacy.findings.find(f => f.rule === 'headers.xss_protection.legacy')?.severity, 'info')
  const disabled = await scanHeaders({ ...secureHeaders, 'x-xss-protection': '0' })
  assert.ok(!disabled.findings.some(f => f.rule === 'headers.xss_protection.legacy'))

  // 新增的 info 規則不影響分數：加上這三條前後的分數相同
  const withoutNew = bare.findings.filter(f => !['headers.coop.missing', 'headers.corp.missing', 'headers.hsts.not_preload_ready'].includes(f.rule))
  assert.equal(scoreFindings(withoutNew).score, bare.score)
})

test('I4／I6：憑證到期分級（預設門檻 7／14／21）——≤7 天 critical、≤14 high、≤21 medium、其餘不報', async () => {
  const tlsInfo = (daysRemaining: number) => ({ valid: true, daysRemaining, issuer: 'Test CA', subjectAltName: ['example.com'] }) as unknown as AuditFetchResult['tlsInfo']
  const expectations: Array<[number, string | undefined]> = [[3, 'critical'], [7, 'critical'], [8, 'high'], [14, 'high'], [15, 'medium'], [21, 'medium'], [22, undefined], [30, undefined]]
  for (const [days, severity] of expectations) {
    const report = await scanHeaders(secureHeaders, { tlsInfo: tlsInfo(days) })
    assert.equal(report.findings.find(f => f.rule === 'tls.cert.expiring')?.severity, severity, `${days} 天`)
  }
})

test('I4：有注入 fetcher 卻沒注入 httpUpgradeProber 時，不送 http:// 探測', async () => {
  const report = await scanHeaders(secureHeaders)
  assert.ok(!report.findings.some(f => f.rule.startsWith('redirect.http_')))
  assert.ok(!report.warnings.some(w => w.startsWith('HTTP_UPGRADE_PROBE_FAILED')))
})
