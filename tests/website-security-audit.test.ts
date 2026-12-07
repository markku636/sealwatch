import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkWebsiteSecurityAudit, toWebsiteSecurityAudit, websiteSecurityAuditConfigSchema } from '../server/services/monitor/checkers/website-security-audit-checker'

// 2026-12-08：Website audit＋Security scan 合併成 Website Security audit
const up = (score: number, code: string, msg: string) => async () => ({ status: 1, ping: score, code, msg })
const down = (score: number, code: string, msg: string) => async () => ({ status: 0, ping: score, code, msg })

test('兩半都過才 UP；ping 記較低的分數；訊息兩段都留', async () => {
  const calls: any[] = []
  const audit = async (monitor: any) => { calls.push(['audit', monitor.body]); return { status: 1, ping: 82, code: 'AUDIT_OK', msg: 'Audit 82/100 (B)' } }
  const security = async (monitor: any) => { calls.push(['security', monitor.body]); return { status: 1, ping: 74, code: 'SCAN_OK', msg: 'Scan 74/100 (C)' } }
  const result = await checkWebsiteSecurityAudit({ id: 1, url: 'https://a.example/', body: JSON.stringify({ audit: { minScore: 70 }, security: { failOn: 'high' } }) }, Date.now(), undefined, { audit, security })
  assert.deepEqual(result, { status: 1, ping: 74, code: 'WSA_OK', msg: 'Audit 82/100 (B) | Scan 74/100 (C)' })
  assert.deepEqual(calls, [['audit', { url: 'https://a.example/', minScore: 70 }], ['security', { url: 'https://a.example/', minScore: 60, failOn: 'high' }]])
})

test('任一半失敗就 DOWN，code 取失敗那一半；沒拿到分數的一半 ping 記 0', async () => {
  const low = await checkWebsiteSecurityAudit({ url: 'https://a.example/', body: '{}' }, Date.now(), undefined, { audit: up(90, 'AUDIT_OK', 'a'), security: down(40, 'SCAN_LOW', 's') })
  assert.equal(low.status, 0); assert.equal(low.code, 'SCAN_LOW'); assert.equal(low.ping, 40)
  const error = await checkWebsiteSecurityAudit({ url: 'https://a.example/', body: '{}' }, Date.now(), undefined, { audit: down(1234, 'AUDIT_ERROR', 'boom'), security: up(80, 'SCAN_OK', 's') })
  assert.equal(error.status, 0); assert.equal(error.code, 'AUDIT_ERROR'); assert.equal(error.ping, 0, 'elapsed ms is not a score')
})

test('關掉其中一半就只跑另一半；兩半都關是設定錯誤', async () => {
  let securityRan = false
  const onlyAudit = await checkWebsiteSecurityAudit({ url: 'https://a.example/', body: { security: { enabled: false } } }, Date.now(), undefined, { audit: up(88, 'AUDIT_OK', 'a'), security: async () => { securityRan = true; return { status: 0, ping: 0 } as any } })
  assert.equal(onlyAudit.status, 1); assert.equal(onlyAudit.ping, 88); assert.equal(securityRan, false)
  const none = await checkWebsiteSecurityAudit({ url: 'https://a.example/', body: { audit: { enabled: false }, security: { enabled: false } } }, Date.now())
  assert.equal(none.code, 'CONFIG_ERROR')
  assert.equal(websiteSecurityAuditConfigSchema.safeParse({ audit: { nope: 1 } }).success, false, 'each part stays strict')
  assert.equal((await checkWebsiteSecurityAudit({ body: '{}' }, Date.now())).code, 'CONFIG_ERROR', 'URL required')
})

test('舊型別轉換：設定整份搬到對應的一半、另一半關閉；其他型別不動', () => {
  const audit = toWebsiteSecurityAudit({ type: 'site-audit', body: JSON.stringify({ url: 'https://a.example/', minScore: 70, keyword: 'Hi' }) })
  assert.equal(audit.type, 'website-security-audit')
  assert.deepEqual(JSON.parse(audit.body!), { url: 'https://a.example/', audit: { minScore: 70, keyword: 'Hi' }, security: { enabled: false } })
  const scan = toWebsiteSecurityAudit({ type: 'security-scan', body: JSON.stringify({ minScore: 50, failOn: 'high' }) })
  assert.deepEqual(JSON.parse(scan.body!), { audit: { enabled: false }, security: { minScore: 50, failOn: 'high' } })
  assert.ok(websiteSecurityAuditConfigSchema.safeParse(JSON.parse(audit.body!)).success && websiteSecurityAuditConfigSchema.safeParse(JSON.parse(scan.body!)).success)
  const broken = toWebsiteSecurityAudit({ type: 'site-audit', body: '{not json' })
  assert.deepEqual(JSON.parse(broken.body!), { audit: {}, security: { enabled: false } })
  const http = { type: 'http', body: null }
  assert.equal(toWebsiteSecurityAudit(http), http)
})
