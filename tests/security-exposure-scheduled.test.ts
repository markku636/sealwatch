import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { lookup, resolveMx, resolveTxt } from 'node:dns/promises'
import type { AuditFetchResult } from '../server/services/site-audit/audit'
import { runSecurityScan } from '../server/services/security-scan/scan'
import { checkSecurityScan, securityScanConfigSchema, type SecurityScanCheckDeps } from '../server/services/monitor/checkers/security-scan-checker'
import { websiteSecurityAuditConfigSchema } from '../server/services/monitor/checkers/website-security-audit-checker'
import { verifyStoredOwnership, VERIFY_TTL_MS, type TokenStore, type VerifyTokenEntry } from '../server/services/security-scan/verify'
import type { SecurityFinding } from '../shared/types/security-scan'

// I5：排程掃描的敏感路徑探測 —— 預設關、只用已儲存的 token、未驗證完全不送 HEAD、每 24 小時最多一次

const NOW = Date.parse('2026-12-11T00:00:00.000Z')
const HOUR = 3_600_000
const fakeLookup = (async () => [{ address: '93.184.216.34', family: 4 }]) as unknown as typeof lookup
const noTxt = (async () => { throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' }) }) as unknown as typeof resolveTxt
const noMx = (async () => []) as unknown as typeof resolveMx

/** 假 fetcher：記下每個請求；/.env 回 200 text/plain（會成為 exposure 發現），其他路徑 404。 */
function countingFetcher() {
  const calls: Array<{ method: string; path: string }> = []
  const fetcher = async (url: string, method: string): Promise<AuditFetchResult> => {
    const path = new URL(url).pathname
    calls.push({ method, path })
    const exposed = method === 'HEAD' && path === '/.env'
    return {
      status: method === 'HEAD' ? (exposed ? 200 : 404) : 200,
      headers: exposed ? { 'content-type': 'text/plain' } : { 'content-type': 'text/html' },
      body: method === 'HEAD' ? '' : '<html><head><title>Shop</title></head><body>ok</body></html>',
      elapsed: 3, finalUrl: url, tlsInfo: null, redirectChain: [],
    }
  }
  return { calls, fetcher, heads: () => calls.filter(call => call.method === 'HEAD') }
}

function harness(options: { ownership?: 'verified' | 'unverified' | 'expired' | 'no-token'; last?: { probedAt: string; findings: SecurityFinding[] } | null } = {}) {
  const net = countingFetcher()
  const verifyCalls: Array<[number, string]> = []
  const saved: any[] = []
  const deps: SecurityScanCheckDeps = {
    scan: (input, opts) => runSecurityScan(input, { ...opts, fetcher: net.fetcher as any, lookupFn: fakeLookup, resolveTxtFn: noTxt, resolveMxFn: noMx, tlsProber: async () => ({ legacy: false, errors: [] }), now: new Date(NOW) }),
    saveReport: async (_id, report) => { saved.push(report) },
    verifyStoredOwnership: async (workspaceId, url) => { verifyCalls.push([workspaceId, url]); return options.ownership ?? 'unverified' },
    loadLastProbe: async () => options.last ?? null,
    now: () => NOW,
  }
  return { deps, net, verifyCalls, saved }
}
const monitor = (security: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  ({ id: 41, workspaceId: 7, environmentId: 8, url: 'https://shop.example.com/', body: JSON.stringify({ minScore: 0, ...security }), ...extra })

test('預設關：沒勾選就不驗證擁有權、不送任何 HEAD', async () => {
  const h = harness({ ownership: 'verified' })
  const result = await checkSecurityScan(monitor({}), Date.now(), undefined, h.deps)
  assert.equal(result.status, 1)
  assert.equal(h.verifyCalls.length, 0)
  assert.equal(h.net.heads().length, 0)
  assert.equal(h.saved[0].profile, 'passive')
  assert.equal(h.saved[0].limits.probedAt, undefined)
})

test('未驗證（沒有已存 token／驗證不符）：一個 HEAD 都不送，報告與心跳都提示', async () => {
  for (const ownership of ['no-token', 'unverified'] as const) {
    const h = harness({ ownership })
    const result = await checkSecurityScan(monitor({ exposure: { enabled: true } }), Date.now(), undefined, h.deps)
    assert.deepEqual(h.verifyCalls, [[7, 'https://shop.example.com/']])
    assert.equal(h.net.heads().length, 0, `${ownership}：未驗證不得送 HEAD`)
    assert.deepEqual(h.net.calls.map(call => call.method), ['GET'], '只有首頁那一次 GET')
    assert.equal(h.saved[0].profile, 'passive')
    assert.ok(h.saved[0].warnings.some((warning: string) => warning.startsWith('OWNERSHIP_UNVERIFIED')))
    assert.equal(h.saved[0].limits.probedAt, undefined)
    assert.match(result.msg, /ownership not verified, path probes skipped/)
  }
})

test('驗證到期：退回被動、不送 HEAD，提示驗證已到期', async () => {
  const h = harness({ ownership: 'expired' })
  const result = await checkSecurityScan(monitor({ exposure: { enabled: true } }), Date.now(), undefined, h.deps)
  assert.equal(h.net.heads().length, 0)
  assert.ok(h.saved[0].warnings.some((warning: string) => warning.startsWith('OWNERSHIP_EXPIRED')))
  assert.match(result.msg, /ownership verification expired/)
})

test('已驗證：以 active_light 探測、HEAD 數 ≤ maxProbes、exposure 發現進報告並記 probedAt', async () => {
  const h = harness({ ownership: 'verified' })
  const result = await checkSecurityScan(monitor({ exposure: { enabled: true, maxProbes: 4 } }), Date.now(), undefined, h.deps)
  const report = h.saved[0]
  assert.equal(report.profile, 'active_light')
  assert.equal(h.net.heads().length, 4)
  assert.ok(h.net.heads().every(call => call.method === 'HEAD'))
  assert.ok(report.limits.probesUsed <= 4)
  assert.equal(report.limits.probedAt, new Date(NOW).toISOString())
  const exposure = report.findings.filter((finding: SecurityFinding) => finding.category === 'exposure')
  assert.equal(exposure.length, 1); assert.equal(exposure[0].severity, 'high')
  assert.ok(!report.warnings.some((warning: string) => warning.startsWith('OWNERSHIP_')))
  assert.doesNotMatch(result.msg, /path probes skipped/)

  const full = harness({ ownership: 'verified' })
  await checkSecurityScan(monitor({ exposure: { enabled: true } }), Date.now(), undefined, full.deps)
  assert.equal(full.net.heads().length, 6, '預設最多 6 個')
})

test('24 小時內已探測：不驗證、不送 HEAD，沿用上次 exposure 發現並重新計分', async () => {
  const first = harness({ ownership: 'verified' })
  await checkSecurityScan(monitor({ exposure: { enabled: true } }), Date.now(), undefined, first.deps)
  const probed = first.saved[0]
  const h = harness({ ownership: 'verified', last: { probedAt: new Date(NOW - 2 * HOUR).toISOString(), findings: probed.findings } })
  await checkSecurityScan(monitor({ exposure: { enabled: true } }), Date.now(), undefined, h.deps)
  const report = h.saved[0]
  assert.equal(h.verifyCalls.length, 0)
  assert.equal(h.net.heads().length, 0)
  assert.equal(report.profile, 'passive')
  assert.equal(report.limits.probedAt, new Date(NOW - 2 * HOUR).toISOString())
  assert.deepEqual(report.findings.filter((f: SecurityFinding) => f.category === 'exposure').map((f: SecurityFinding) => f.key), probed.findings.filter((f: SecurityFinding) => f.category === 'exposure').map((f: SecurityFinding) => f.key))
  assert.equal(report.score, probed.score, '沿用的發現照常扣分')
  assert.ok(report.warnings.some((warning: string) => warning.startsWith('EXPOSURE_CARRIED')))
  assert.ok(!report.warnings.some((warning: string) => warning.startsWith('EXPOSURE_SKIPPED')))

  const stale = harness({ ownership: 'verified', last: { probedAt: new Date(NOW - 25 * HOUR).toISOString(), findings: [] } })
  await checkSecurityScan(monitor({ exposure: { enabled: true } }), Date.now(), undefined, stale.deps)
  assert.equal(stale.verifyCalls.length, 1, '超過 24 小時才再驗證、再探測')
  assert.equal(stale.net.heads().length, 6)
})

test('試跑、關掉 exposure 類別、maxProbes 0 都不驗證也不探測', async () => {
  for (const [label, target] of [
    ['trial', monitor({ exposure: { enabled: true } }, { includeTrialResponse: true })],
    ['category off', monitor({ exposure: { enabled: true }, categories: { exposure: false } })],
    ['maxProbes 0', monitor({ exposure: { enabled: true, maxProbes: 0 } })],
    ['no workspace', monitor({ exposure: { enabled: true } }, { workspaceId: undefined })],
  ] as const) {
    const h = harness({ ownership: 'verified' })
    await checkSecurityScan(target, Date.now(), undefined, h.deps)
    assert.equal(h.verifyCalls.length, 0, label)
    assert.equal(h.net.heads().length, 0, label)
  }
})

test('設定：exposure 選填、maxProbes 0–6；WSA 的 security 一半也收', () => {
  assert.equal(securityScanConfigSchema.safeParse({ exposure: { enabled: true } }).success, true)
  assert.equal(securityScanConfigSchema.safeParse({ exposure: { enabled: true, maxProbes: 6 } }).success, true)
  assert.equal(securityScanConfigSchema.safeParse({ exposure: { enabled: true, maxProbes: 7 } }).success, false)
  assert.equal(securityScanConfigSchema.safeParse({ exposure: { enabled: true, token: 'x' } }).success, false, '不收使用者給的 token')
  assert.equal(websiteSecurityAuditConfigSchema.safeParse({ security: { exposure: { enabled: true, maxProbes: 3 } } }).success, true)
})

function memoryStore(entries: VerifyTokenEntry[]): TokenStore {
  return { read: async () => entries, write: async () => { throw new Error('read only') } }
}

test('verifyStoredOwnership：只用已儲存的 token；沒有或過期時不送任何請求', async () => {
  const dns: string[] = [], http: string[] = []
  const deps = (records: string[] | null, body: string | null, entries: VerifyTokenEntry[]) => ({
    store: memoryStore(entries), now: () => NOW,
    resolveTxtFn: (async (name: string) => { dns.push(name); if (!records) throw new Error('ENODATA'); return records.map(value => [value]) }) as unknown as typeof resolveTxt,
    fetcher: (async (url: string) => { http.push(url); return { status: body === null ? 404 : 200, headers: {}, body: body ?? '', elapsed: 1, finalUrl: url, tlsInfo: null, redirectChain: [] } }) as any,
  })
  const entry = (token: string, ageMs: number, extra: Partial<VerifyTokenEntry> = {}): VerifyTokenEntry => ({ token, workspaceId: 7, host: 'shop.example.com', createdAt: NOW - ageMs, ...extra })
  const url = 'https://shop.example.com/'

  assert.equal(await verifyStoredOwnership(7, url, deps(['sealscan-verify=t1'], 't1', [])), 'no-token')
  assert.equal(await verifyStoredOwnership(7, url, deps(['sealscan-verify=t1'], 't1', [entry('t1', 1, { workspaceId: 99 })])), 'no-token', '別的 workspace 的 token 不算')
  assert.equal(await verifyStoredOwnership(7, url, deps(['sealscan-verify=t1'], 't1', [entry('t1', VERIFY_TTL_MS + 1)])), 'expired')
  assert.deepEqual([dns, http], [[], []], '沒有 token 或過期時不查 DNS、不送 HTTP')

  assert.equal(await verifyStoredOwnership(7, url, deps(['sealscan-verify=t1'], null, [entry('t1', HOUR)])), 'verified')
  assert.equal(http.length, 0, 'DNS TXT 通過就不讀驗證檔')
  assert.equal(await verifyStoredOwnership(7, url, deps(null, 't1\n', [entry('t1', HOUR)])), 'verified')
  assert.deepEqual(http, ['https://shop.example.com/.well-known/sealscan-verify.txt'])
  assert.equal(await verifyStoredOwnership(7, url, deps(['sealscan-verify=old'], 'old', [entry('old', 2 * HOUR), entry('new', HOUR)])), 'unverified', '只認最新的一組（重新取得會輪替）')
  assert.equal(await verifyStoredOwnership(7, url, deps(null, null, [entry('t1', HOUR)])), 'unverified')
  assert.equal(await verifyStoredOwnership(7, 'https://user:pw@shop.example.com/', deps(['sealscan-verify=t1'], 't1', [entry('t1', HOUR)])), 'unverified')
})
