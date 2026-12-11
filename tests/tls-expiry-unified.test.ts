import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { lookup, resolveMx, resolveTxt } from 'node:dns/promises'
import type { AuditFetchResult } from '../server/services/site-audit/audit'
import { runSecurityScan } from '../server/services/security-scan/scan'
import { checkSecurityScan } from '../server/services/monitor/checkers/security-scan-checker'
import { checkWebsiteSecurityAudit } from '../server/services/monitor/checkers/website-security-audit-checker'
import { projectTLSCache } from '../server/utils/tls-cache'
import { certificateExpirySeverity, certificateExpiryWindow, DEFAULT_TLS_EXPIRY_DAYS, loadTlsExpiryDays, parseTlsExpiryDays, TLS_EXPIRY_SETTING_KEY } from '../server/utils/tls-expiry-settings'
import { certificateCounts, certificateRow, certificateTone, filterCertificates } from '../shared/certificate-overview'
import type { SecurityScanReport } from '../shared/types/security-scan'

// I6：到期通知、安全掃描 finding、憑證總覽三處用同一組門檻（server/utils/tls-expiry-settings.ts）

const now = new Date('2026-12-11T00:00:00.000Z')
const day = 86_400_000
const fakeLookup = (async () => [{ address: '93.184.216.34', family: 4 }]) as unknown as typeof lookup
const noTxt = (async () => { throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' }) }) as unknown as typeof resolveTxt
const noMx = (async () => []) as unknown as typeof resolveMx
const tlsInfo = (daysRemaining: number) => ({
  valid: true, issuer: 'CN=Test CA', subject: 'CN=example.com', validFrom: new Date(now.getTime() - 60 * day),
  validTo: new Date(now.getTime() + daysRemaining * day), daysRemaining, fingerprint: 'AA:BB:CC', serialNumber: '01', subjectAltName: ['example.com'],
}) as unknown as AuditFetchResult['tlsInfo']
const page = (daysRemaining: number): AuditFetchResult => ({
  status: 200, headers: { 'strict-transport-security': 'max-age=63072000; includeSubDomains; preload' }, body: '<html><head><title>x</title></head></html>',
  elapsed: 5, finalUrl: 'https://example.com/', tlsInfo: tlsInfo(daysRemaining), redirectChain: [],
})
async function scanSeverity(daysRemaining: number, tlsExpiryDays?: number[]) {
  const report = await runSecurityScan({ url: 'https://example.com/' }, {
    fetcher: async () => page(daysRemaining), lookupFn: fakeLookup, resolveTxtFn: noTxt, resolveMxFn: noMx,
    tlsProber: async () => ({ legacy: false, errors: [] }), now, ...(tlsExpiryDays ? { tlsExpiryDays } : {}),
  })
  return { report, severity: report.findings.find(finding => finding.rule === 'tls.cert.expiring')?.severity }
}
/** 與 commit-result.ts 到期通知相同的判斷：跨過的門檻中最緊急的那一個。 */
const notifyThreshold = (daysRemaining: number, days: number[]) => {
  const reached = parseTlsExpiryDays(days).filter(threshold => daysRemaining <= threshold)
  return reached.length ? Math.min(...reached) : undefined
}
const certRow = (id: number, daysRemaining: number) => certificateRow({ id, name: `m${id}`, configVersion: 1, interval: 60, timeout: 30,
  tlsInfo: { validTo: new Date(now.getTime() + daysRemaining * day + 3_600_000).toISOString(), checkedAt: now.toISOString(), configVersion: 1, valid: true, issuer: 'CN=CA', subject: 'CN=x' } }, now)!

test('門檻推導：critical／high／medium 與總覽的 soon／urgent 天數', () => {
  assert.deepEqual(DEFAULT_TLS_EXPIRY_DAYS, [7, 14, 21])
  assert.deepEqual([3, 7, 8, 14, 15, 21, 22].map(days => certificateExpirySeverity(days)), ['critical', 'critical', 'high', 'high', 'medium', 'medium', null])
  assert.deepEqual([5, 10, 30, 31].map(days => certificateExpirySeverity(days, [30, 5, 10])), ['critical', 'high', 'medium', null], '未排序也照遞增解讀')
  assert.deepEqual([10, 11].map(days => certificateExpirySeverity(days, [10])), ['critical', null], '只有一個門檻時只有 critical')
  assert.deepEqual([7, 30, 31].map(days => certificateExpirySeverity(days, [7, 30])), ['critical', 'high', null], '兩個門檻時沒有 medium')
  assert.equal(certificateExpirySeverity(5, 'garbage'), 'critical', '壞設定退回預設')
  assert.deepEqual(certificateExpiryWindow(), { soonDays: 21, urgentDays: 14 })
  assert.deepEqual(certificateExpiryWindow([3, 7, 14, 30, 60]), { soonDays: 60, urgentDays: 7 })
  assert.deepEqual(certificateExpiryWindow([10]), { soonDays: 10, urgentDays: 10 })
})

test('loadTlsExpiryDays：監控自己的設定優先，其次全域設定，讀不到用預設', async () => {
  const keys: string[] = []
  const db = (value: string | null) => ({ setting: { findUnique: async ({ where }: { where: { key: string } }) => { keys.push(where.key); return { value } } } })
  assert.deepEqual(await loadTlsExpiryDays(db('[30,7,14]')), [7, 14, 30])
  assert.deepEqual(keys, [TLS_EXPIRY_SETTING_KEY])
  assert.deepEqual(await loadTlsExpiryDays(db('[30,7,14]'), [3]), [3])
  assert.deepEqual(await loadTlsExpiryDays(db('[30,7,14]'), []), [7, 14, 30], '空陣列當作沒設')
  assert.deepEqual(await loadTlsExpiryDays({ setting: { findUnique: async () => null } }), DEFAULT_TLS_EXPIRY_DAYS)
  assert.deepEqual(await loadTlsExpiryDays({ setting: { findUnique: async () => { throw new Error('db down') } } }), DEFAULT_TLS_EXPIRY_DAYS)
})

test('設定從 7／14／21 改成 7／14／30：通知、掃描嚴重度、總覽 soon 三處同時改變', async () => {
  const before = [7, 14, 21], after = [7, 14, 30]
  // 1. 到期通知
  assert.equal(notifyThreshold(25, before), undefined)
  assert.equal(notifyThreshold(25, after), 30)
  // 2. 安全掃描 finding
  assert.equal((await scanSeverity(25)).severity, undefined, '預設門檻下 25 天不報')
  assert.equal((await scanSeverity(25, before)).severity, undefined)
  assert.equal((await scanSeverity(25, after)).severity, 'medium')
  assert.equal((await scanSeverity(10, [3, 10, 30])).severity, 'high')
  // 3. 憑證總覽
  const rows = [certRow(1, 25), certRow(2, 10), certRow(3, 60)]
  assert.deepEqual(filterCertificates(rows, 'soon', certificateExpiryWindow(before)).map(row => row.id), [2])
  assert.deepEqual(filterCertificates(rows, 'soon', certificateExpiryWindow(after)).map(row => row.id), [2, 1])
  assert.deepEqual(certificateCounts(rows, certificateExpiryWindow(after)), { all: 3, soon: 2, expired: 0 })
  assert.equal(certificateTone(rows[0]!, certificateExpiryWindow(before)), 'success')
  assert.equal(certificateTone(rows[0]!, certificateExpiryWindow(after)), 'warning')
  assert.equal(certificateTone(rows[1]!, certificateExpiryWindow(after)), 'danger', '≤ 第二個門檻（high）顯示紅色')
})

test('掃描報告帶憑證公開欄位，形狀可直接交給 projectTLSCache（monitors.tls_info 的既有寫入路徑）', async () => {
  const { report } = await scanSeverity(40)
  assert.ok(report.certificate)
  assert.equal(report.certificate!.validTo, new Date(now.getTime() + 40 * day).toISOString())
  assert.equal(report.certificate!.fingerprint, 'AA:BB:CC')
  assert.deepEqual(report.certificate!.subjectAltName, ['example.com'])
  const cache = projectTLSCache(report.certificate, 3, now)
  assert.ok(cache, 'projectTLSCache 接受這個形狀')
  assert.equal(cache!.daysRemaining, 40); assert.equal(cache!.configVersion, 3); assert.equal(cache!.fingerprint, 'AA:BB:CC')
  const plain = await runSecurityScan({ url: 'http://example.com/' }, { fetcher: async () => ({ ...page(40), finalUrl: 'http://example.com/' }), lookupFn: fakeLookup, resolveTxtFn: noTxt, resolveMxFn: noMx, now })
  assert.equal(plain.certificate, undefined, 'http 目標沒有憑證')
})

function baseReport(certificate?: SecurityScanReport['certificate']): SecurityScanReport {
  return {
    url: 'https://example.com/', finalUrl: 'https://example.com/', host: 'example.com', profile: 'passive', checkedAt: now.toISOString(), durationMs: 1,
    score: 100, grade: 'A', riskLevel: 'none', findings: [], fingerprint: { status: 200, title: null, server: null, technologies: [], finalUrl: 'https://example.com/', redirects: 0 },
    warnings: [], limits: { maxProbes: 6, probesUsed: 0, maxFindings: 100 }, ...(certificate ? { certificate } : {}),
  }
}
const certificate = { valid: true, issuer: 'CN=CA', subject: 'CN=example.com', validFrom: null, validTo: new Date(now.getTime() + 9 * day).toISOString(), daysRemaining: 9, fingerprint: 'FF', serialNumber: '02', subjectAltName: ['example.com'] }

test('排程掃描：門檻交給引擎、憑證交給 completeMonitorRun；試跑不回 tlsInfo', async () => {
  const options: any[] = [], loaded: unknown[] = []
  const deps = {
    scan: async (_input: any, opts?: any) => { options.push(opts); return baseReport(certificate) },
    loadExpiryDays: async (monitor: { tlsExpiryDays?: unknown }) => { loaded.push(monitor.tlsExpiryDays); return [5, 10, 30] },
  }
  const scheduled = await checkSecurityScan({ id: 9, url: 'https://example.com/', tlsExpiryDays: [5, 10, 30], body: '{}' }, Date.now(), undefined, deps)
  assert.deepEqual(options[0].tlsExpiryDays, [5, 10, 30])
  assert.deepEqual(loaded, [[5, 10, 30]])
  assert.deepEqual(scheduled.tlsInfo, certificate)
  const trial = await checkSecurityScan({ id: 9, url: 'https://example.com/', body: '{}', includeTrialResponse: true }, Date.now(), undefined, deps)
  assert.equal(trial.tlsInfo, undefined)
  const noCert = await checkSecurityScan({ id: 9, url: 'https://example.com/', body: '{}' }, Date.now(), undefined, { scan: async () => baseReport() })
  assert.equal(noCert.tlsInfo, undefined)
  const failingLoader = await checkSecurityScan({ id: 9, url: 'https://example.com/', body: '{}' }, Date.now(), undefined, { scan: async (_i: any, opts?: any) => { options.push(opts); return baseReport() }, loadExpiryDays: async () => { throw new Error('db') } })
  assert.equal(failingLoader.status, 1, '讀不到門檻不影響判定')
  assert.equal(options.at(-1).tlsExpiryDays, undefined)
})

test('Website Security audit 把安全掃描的憑證往上傳；只跑健檢時沒有', async () => {
  const withCert = await checkWebsiteSecurityAudit({ id: 1, url: 'https://example.com/', body: '{}' }, Date.now(), undefined, {
    audit: async () => ({ status: 1, ping: 90, code: 'AUDIT_OK', msg: 'a' }),
    security: async () => ({ status: 0, ping: 40, code: 'SCAN_LOW', msg: 's', tlsInfo: certificate }) as any,
  })
  assert.equal(withCert.status, 0)
  assert.deepEqual(withCert.tlsInfo, certificate, '即使安全那一半 DOWN 也記錄憑證')
  const auditOnly = await checkWebsiteSecurityAudit({ id: 1, url: 'https://example.com/', body: { security: { enabled: false } } }, Date.now(), undefined, {
    audit: async () => ({ status: 1, ping: 90, code: 'AUDIT_OK', msg: 'a' }),
  })
  assert.equal('tlsInfo' in auditOnly, false)
})
