// README 截圖用的示範資料：一個「看起來像真的在用」的 workspace（多種監控、30 天心跳、網站安全健檢報告與發現、狀態頁）。
// 只寫整合 harness 每次建立的隔離 DB；名稱與網址一律是 example.com 類的示範值，不含真實網域、email 或金鑰。
import bcrypt from 'bcryptjs'
import assert from 'node:assert/strict'
import { request, data, prisma, type Identity, type Scope } from './http'

export interface ReadmeFixtures { http: number; wsa: number; monitors: number[] }

const HOUR = 3600_000

/** 固定名稱的示範帳號（畫面右上角看得到，不用測試前綴＋時間戳） */
export async function demoUser(username = 'demo'): Promise<Identity> {
  const record = await prisma.user.create({ data: { username, password: await bcrypt.hash('demo-password', 4) } })
  const response = await request('/api/auth/login', 'POST', undefined, undefined, { username, password: 'demo-password' })
  assert.equal(response.status, 200, await response.clone().text())
  return { id: record.id, username, cookie: response.headers.getSetCookie().map(x => x.split(';')[0]).join('; ') }
}

async function create(identity: Identity, scope: Scope, body: Record<string, unknown>): Promise<number> {
  return (await data(await request('/api/v1/monitors', 'POST', identity, scope, body))).data.id as number
}

/** 30 天、每小時一筆心跳；outages 是「幾小時前」會 DOWN 的區段 */
async function seedBeats(scope: Scope, monitorId: number, basePing: number, outages: Array<[number, number]> = [], msg = 'OK'): Promise<void> {
  const now = Date.now()
  const beats = Array.from({ length: 720 }, (_, i) => {
    const hoursAgo = i + 1
    const down = outages.some(([from, to]) => hoursAgo <= from && hoursAgo >= to)
    const wave = Math.round(Math.sin(i / 5) * basePing * 0.15 + ((i * 37) % 23))
    return {
      monitorId, status: down ? 0 : 1, time: new Date(i === 0 ? now - 10_000 : now - i * HOUR), coverageSeconds: 3600,
      ping: down ? null : Math.max(5, basePing + wave), msg: down ? 'connect ETIMEDOUT' : msg, checkCode: down ? 'TIMEOUT' : 'OK',
      important: outages.some(([from, to]) => hoursAgo === from || hoursAgo === to - 1),
    }
  })
  // 依時間由舊到新寫入：dashboard 卡片以 id 大小判斷哪一筆最新
  await prisma.heartbeat.createMany({ data: [...beats].reverse() })
  const latest = beats[0]!
  const lastChange = beats.find(beat => beat.status !== latest.status)
  await prisma.monitorState.create({ data: { monitorId, workspaceId: scope.workspaceId, environmentId: scope.environmentId, status: latest.status, ping: latest.ping ?? 0, checkCode: latest.checkCode, checkedAt: latest.time, statusChangedAt: lastChange?.time ?? beats[beats.length - 1]!.time } })
}

const finding = (rule: string, category: string, title: string, severity: string, recommendation: string, cwe: string) => ({
  key: `${rule}|https://www.example.com/|`, rule, title, severity, category, detail: `${title}.`, recommendation,
  location: { url: 'https://www.example.com/' }, evidence: {}, cwe: [cwe], refs: [], tags: ['passive'],
})

export const DEMO_FINDINGS = [
  finding('cookies.attributes', 'cookies', 'Session cookie without Secure', 'high', 'Add the Secure attribute to the session cookie.', 'CWE-614'),
  finding('headers.csp.missing', 'headers', 'Content-Security-Policy is missing', 'medium', 'Add a Content-Security-Policy header.', 'CWE-693'),
  finding('dns.dmarc.policy_none', 'dns', 'DMARC policy is p=none', 'low', 'Move the DMARC policy to quarantine or reject.', 'CWE-290'),
  finding('headers.hsts.short', 'headers', 'HSTS max-age is short', 'low', 'Set max-age to at least one year.', 'CWE-319'),
  finding('fingerprint.server_version', 'fingerprint', 'Server header reveals the nginx version', 'info', 'Hide the version with server_tokens off.', 'CWE-200'),
]

export async function seedReadmeWorkspace(identity: Identity, scope: Scope): Promise<ReadmeFixtures> {
  const http = await create(identity, scope, { name: 'Checkout API', type: 'http', url: 'https://shop.example.com/api/health', active: true, interval: 300,
    assertions: { version: 1, mode: 'all', rules: [{ id: 'status', source: 'status', operator: 'equals', expected: 200 }, { id: 'latency', source: 'responseTime', operator: 'lt', expected: 800 }] } })
  const others: Array<[Record<string, unknown>, number, Array<[number, number]>]> = [
    [{ name: 'Marketing site', type: 'keyword', url: 'https://www.example.com/', keyword: 'Welcome', active: true, interval: 300 }, 240, []],
    [{ name: 'Public API status', type: 'json-query', url: 'https://api.example.com/v1/status', jsonPath: '$.status', expectedValue: 'ok', active: true, interval: 300 }, 110, [[200, 199]]],
    [{ name: 'Docs site', type: 'http', url: 'https://docs.example.com/', active: true, interval: 300 }, 320, []],
    [{ name: 'Customer login page', type: 'http', url: 'https://app.example.com/login', active: true, interval: 300 }, 180, [[3, 3]]],
    [{ name: 'Orders gRPC service', type: 'grpc', hostname: 'grpc.example.com', port: 443, grpcServiceName: 'orders.v1.Orders', grpcEnableTls: true, active: true, interval: 300 }, 45, []],
    [{ name: 'PostgreSQL port', type: 'tcp', hostname: 'db.example.com', port: 5432, active: true, interval: 300 }, 12, []],
    [{ name: 'Mail MX record', type: 'dns', hostname: 'example.com', dnsRecordType: 'MX', dnsResolver: '1.1.1.1', active: true, interval: 3600 }, 30, []],
    [{ name: 'Live price feed', type: 'websocket', url: 'wss://ws.example.com/prices', keyword: 'price', active: true, interval: 300 }, 70, [[90, 88]]],
  ]
  const monitors = [http]
  await seedBeats(scope, http, 140, [[30, 29]])
  for (const [body, ping, outages] of others) {
    const id = await create(identity, scope, body)
    monitors.push(id)
    await seedBeats(scope, id, ping, outages)
  }

  // 網站安全健檢：兩半各有兩份報告，最新一份安全報告有 5 個發現；發現的生命週期表也有對應列
  const wsa = await create(identity, scope, { name: 'Company website security', type: 'website-security-audit', url: 'https://www.example.com/', active: true, interval: 86400,
    body: JSON.stringify({ url: 'https://www.example.com/', audit: { minScore: 70 }, security: { minScore: 60, failOn: 'high', alertOnNew: true } }) })
  monitors.push(wsa)
  const now = Date.now(), older = new Date(now - 24 * HOUR), newer = new Date(now - 20 * 60_000)
  const insights = (seo: number) => ({ categories: { performance: { score: 88, errors: 0, warnings: 1, notices: 0 }, seo: { score: seo, errors: 0, warnings: 0, notices: 1 }, security: { score: 74, errors: 0, warnings: 2, notices: 0 }, bestPractices: { score: 95, errors: 0, warnings: 0, notices: 0 } },
    issues: [{ id: 'meta-description', title: 'The page has no meta description', severity: 'notice', category: 'seo', fix: 'Add a meta description.' }] })
  const auditReport = (score: number, grade: string) => ({ url: 'https://www.example.com/', finalUrl: 'https://www.example.com/', checkedAt: new Date().toISOString(), durationMs: 900, score, grade, insights: insights(score >= 80 ? 90 : 76),
    checks: [{ id: 'tls', label: 'TLS certificate', status: 'pass', summary: '' }, { id: 'headers', label: 'Security headers', status: 'warn', summary: '' }, { id: 'dns', label: 'DNS', status: 'pass', summary: '' }] })
  const securityReport = (findings: typeof DEMO_FINDINGS, score: number, grade: string, riskLevel: string) => ({ url: 'https://www.example.com/', finalUrl: 'https://www.example.com/', host: 'www.example.com', profile: 'passive', checkedAt: new Date().toISOString(), durationMs: 1400,
    score, grade, riskLevel, findings, fingerprint: { status: 200, title: 'Example Inc.', server: 'nginx/1.24.0', technologies: ['nginx'], finalUrl: 'https://www.example.com/', redirects: 1 }, warnings: [], limits: { maxProbes: 6, probesUsed: 0, maxFindings: 100 } })
  await prisma.visualCheckArtifact.createMany({ data: [
    { monitorId: wsa, viewportLabel: 'audit-report', checkedAt: newer, status: 1, metrics: auditReport(86, 'B') },
    { monitorId: wsa, viewportLabel: 'security-report', checkedAt: older, status: 1, metrics: securityReport(DEMO_FINDINGS.slice(1), 82, 'B', 'medium') },
    { monitorId: wsa, viewportLabel: 'security-report', checkedAt: newer, status: 1, metrics: securityReport(DEMO_FINDINGS, 68, 'C', 'high') },
  ] })
  await prisma.heartbeat.createMany({ data: Array.from({ length: 14 }, (_, i) => ({
    monitorId: wsa, status: 1, time: new Date(now - i * 24 * HOUR - 20 * 60_000), coverageSeconds: 7200, ping: i === 0 ? 68 : 82 - (i % 3), msg: i === 0 ? 'Audit 86/100 (B) | Scan 68/100 (C)' : 'Audit 80/100 (B) | Scan 82/100 (B)', checkCode: 'WSA_OK',
  })).reverse() })
  await prisma.monitorState.create({ data: { monitorId: wsa, workspaceId: scope.workspaceId, environmentId: scope.environmentId, status: 1, ping: 68, checkCode: 'WSA_OK', checkedAt: newer, statusChangedAt: new Date(now - 14 * 24 * HOUR) } })
  await prisma.securityFindingState.createMany({ data: [
    ...DEMO_FINDINGS.map((item, i) => ({ workspaceId: scope.workspaceId, environmentId: scope.environmentId, monitorId: wsa, key: item.key, rule: item.rule, category: item.category, severity: item.severity, title: item.title,
      firstSeenAt: i === 0 ? newer : new Date(now - (10 - i) * 24 * HOUR), lastSeenAt: newer, occurrences: i === 0 ? 1 : 10 - i,
      ...(item.rule === 'dns.dmarc.policy_none' ? { triage: 'accepted', triageNote: 'Moving to quarantine after the mail vendor migration.', triagedBy: identity.id, triagedAt: older, triageExpiresAt: new Date(now + 60 * 24 * HOUR) } : {}) })),
    { workspaceId: scope.workspaceId, environmentId: scope.environmentId, monitorId: wsa, key: 'headers.xfo.missing|https://www.example.com/|', rule: 'headers.xfo.missing', category: 'headers', severity: 'medium', title: 'X-Frame-Options is missing',
      firstSeenAt: new Date(now - 12 * 24 * HOUR), lastSeenAt: new Date(now - 5 * 24 * HOUR), resolvedAt: new Date(now - 4 * 24 * HOUR), occurrences: 8 },
  ] })

  // 排程時間推到之後：截圖期間 worker 不會真的去連這些示範網址
  await prisma.monitor.updateMany({ where: { id: { in: monitors } }, data: { nextCheckAt: new Date(now + 6 * HOUR) } })

  const pages = [
    { slug: 'status', title: 'Example Inc. status', description: 'Live status of the Example storefront and API.', monitors: monitors.slice(0, 5) },
    { slug: 'api', title: 'Developer API status', description: 'Public API and webhooks.', monitors: [monitors[2]!, monitors[5]!] },
  ]
  for (const page of pages) await data(await request('/api/v1/status-pages', 'POST', identity, scope, { ...page, published: true }))
  return { http, wsa, monitors }
}

/** README 第二批截圖：分組樹、第二個環境、環境變數與加密密鑰、API key、平台管理員（看 worker 節點頁）。值一律是示範值。 */
export async function seedReadmeOrganization(identity: Identity, scope: Scope, fixtures: ReadmeFixtures): Promise<void> {
  const group = async (name: string, parentId: number | null = null): Promise<number> =>
    (await data(await request('/api/v1/groups', 'POST', identity, scope, { name, parentId }))).data.id as number
  const storefront = await group('Storefront'), checkout = await group('Checkout', storefront)
  const platform = await group('Platform'), security = await group('Security')
  const [http, marketing, publicApi, docs, login, grpc, postgres, mx, prices, wsa] = fixtures.monitors
  const move = async (groupId: number, monitorIds: Array<number | undefined>): Promise<void> => {
    await data(await request('/api/v1/groups/move', 'POST', identity, scope, { monitorIds: monitorIds.filter(Boolean), groupId }))
  }
  await move(checkout, [http, login])
  await move(storefront, [marketing, docs, prices])
  await move(platform, [publicApi, grpc, postgres, mx])
  await move(security, [wsa])

  const environments = `/api/v1/workspaces/${scope.workspaceId}/environments`
  await data(await request(`${environments}/${scope.environmentId}`, 'PUT', identity, scope, {
    name: 'production',
    variables: { baseUrl: 'https://shop.example.com', apiVersion: 'v1', region: 'ap-east-1' },
    secrets: { apiToken: 'demo-token-not-real', dbPassword: 'demo-password-not-real' },
  }))
  const staging = (await data(await request(environments, 'POST', identity, scope, { name: 'staging' }))).data.id as number
  await data(await request(`${environments}/${staging}`, 'PUT', identity, scope, {
    variables: { baseUrl: 'https://staging.shop.example.com', apiVersion: 'v1', region: 'ap-east-1' },
    secrets: { apiToken: 'demo-staging-token-not-real' },
  }))
  await data(await request('/api/v1/api-keys', 'POST', identity, scope, { name: 'CI pipeline', scope: 'write' }))
  await data(await request('/api/v1/api-keys', 'POST', identity, scope, { name: 'Grafana dashboard', scope: 'read', environmentId: scope.environmentId }))
  await data(await request('/api/v1/api-keys', 'POST', identity, scope, { name: 'Claude Code (MCP)', scope: 'read' }))
  await prisma.user.update({ where: { id: identity.id }, data: { platformAdmin: true } })
}
