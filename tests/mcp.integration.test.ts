import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:32510'
const prisma = new PrismaClient()
const users: number[] = []
let owner: { cookie: string; key: string }, stranger: { cookie: string; key: string }, monitorId: number, statusPageSlug: string

async function request(path: string, options: RequestInit = {}) {
  return fetch(base + path, { ...options, headers: { 'content-type': 'application/json', ...options.headers } })
}
async function login(name: string) {
  const user = await prisma.user.create({ data: { username: name + '-' + Date.now(), password: await bcrypt.hash('test-password', 4) } })
  users.push(user.id)
  const response = await request('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: user.username, password: 'test-password' }) })
  assert.equal(response.status, 200, await response.text())
  return { id: user.id, cookie: response.headers.getSetCookie().map(x => x.split(';')[0]).join('; ') }
}
async function apiKey(cookie: string, name: string) {
  const response = await request('/api/v1/api-keys', { method: 'POST', headers: { cookie }, body: JSON.stringify({ name }) })
  assert.equal(response.status, 200, await response.clone().text())
  return (await response.json()).key as string
}
function mcp(key: string | undefined, method: string, params?: unknown) {
  return request('/api/v1/mcp', {
    method: 'POST',
    headers: key ? { 'x-api-key': key } : {},
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) }),
  })
}
async function content(response: Response) {
  assert.equal(response.status, 200, await response.clone().text())
  const body = await response.json()
  assert.equal(body.error, undefined, JSON.stringify(body.error))
  return JSON.parse(body.result.content[0].text)
}

before(async () => {
  const a = await login('mcp-owner'), b = await login('mcp-stranger')
  const response = await request('/api/v1/monitors', { method: 'POST', headers: { cookie: a.cookie }, body: JSON.stringify({
    name: 'mcp-secret-probe', type: 'http', url: 'http://127.0.0.1:39999/?token=SECRET-MCP', active: false,
    headers: { Authorization: 'Bearer TOP-SECRET' },
  }) })
  assert.equal(response.status, 200, await response.clone().text())
  monitorId = (await response.json()).data.id
  statusPageSlug = 'mcp-status-' + Date.now()
  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { personalUserId: a.id }, select: { id: true } })
  await prisma.statusPage.create({ data: { workspaceId: workspace.id, userId: a.id, slug: statusPageSlug, title: 'MCP status probe', published: true } })
  owner = { cookie: a.cookie, key: await apiKey(a.cookie, 'mcp-owner-key') }
  stranger = { cookie: b.cookie, key: await apiKey(b.cookie, 'mcp-stranger-key') }
})
after(async () => {
  const workspaces = await prisma.workspace.findMany({ where: { personalUserId: { in: users } }, select: { id: true } })
  const ids = workspaces.map(w => w.id)
  await prisma.monitor.deleteMany({ where: { workspaceId: { in: ids } } })
  await prisma.statusPage.deleteMany({ where: { workspaceId: { in: ids } } })
  await prisma.apiKey.deleteMany({ where: { userId: { in: users } } })
  await prisma.workspace.deleteMany({ where: { id: { in: ids } } })
  await prisma.user.deleteMany({ where: { id: { in: users } } })
  await prisma.$disconnect()
})

test('MCP endpoint requires existing API key auth and refuses GET', async () => {
  assert.equal((await mcp(undefined, 'ping')).status, 401)
  assert.equal((await mcp('uk_invalid-key-value-with-32-chars', 'ping')).status, 401)
  const response = await request('/api/v1/mcp', { headers: { 'x-api-key': owner.key } })
  assert.equal(response.status, 405)
  assert.equal(response.headers.get('allow'), 'POST')
})

test('every exposed tool is declared read-only with strict input schemas', async () => {
  const listed = await mcp(owner.key, 'tools/list')
  const tools: any[] = (await listed.json()).result.tools
  assert.equal(tools.length, 24)
  for (const tool of tools) {
    assert.equal(tool.annotations?.readOnlyHint, true, tool.name)
    assert.equal(tool.annotations?.destructiveHint, false, tool.name)
    assert.equal(tool.inputSchema?.type, 'object', tool.name)
    assert.equal(tool.inputSchema?.additionalProperties, false, tool.name)
    assert.ok(!/^(create|update|delete|pause|resume|retry|clear|import|apply)$/i.test(tool.name), tool.name)
  }
  const unknown = await mcp(owner.key, 'tools/call', { name: 'delete_monitor', arguments: { id: 1 } })
  assert.equal((await unknown.json()).error.code, -32602)
})

test('workspace owner can change an API key read/write scope from MCP settings', async () => {
  const listed = await request('/api/v1/api-keys', { headers: { cookie: owner.cookie } })
  assert.equal(listed.status, 200, await listed.clone().text())
  const key = (await listed.json()).data.find((entry: any) => entry.name === 'mcp-owner-key')
  assert.ok(key)
  const write = await request(`/api/v1/api-keys/${key.id}`, { method: 'PUT', headers: { cookie: owner.cookie }, body: JSON.stringify({ scope: 'write' }) })
  assert.equal(write.status, 200, await write.clone().text())
  assert.equal((await write.json()).scope, 'write')
  const read = await request(`/api/v1/api-keys/${key.id}`, { method: 'PUT', headers: { cookie: owner.cookie }, body: JSON.stringify({ scope: 'read' }) })
  assert.equal((await read.json()).scope, 'read')
})

test('a read-scoped API key can use the read-only MCP endpoint', async () => {
  // apiKey() creates the default scope=read key; POST normally requires editor in /api/v1 middleware.
  const response = await mcp(owner.key, 'tools/call', { name: 'monitor_overview', arguments: {} })
  assert.equal(response.status, 200, await response.clone().text())
  assert.equal((await response.json()).result.isError, false)
})

test('initialize and tools/list work with an API key', async () => {
  const init = await mcp(owner.key, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
  const initBody: any = await init.json()
  assert.equal(init.headers.get('cache-control'), 'no-store')
  assert.equal(initBody.result.protocolVersion, '2025-06-18')
  assert.equal(initBody.result.serverInfo.name, 'sealwatch')
  const listed = await mcp(owner.key, 'tools/list')
  const names = ((await listed.json()).result.tools as any[]).map(t => t.name)
  assert.deepEqual(names, ['search_monitors', 'monitor_overview', 'get_monitor', 'monitor_heartbeats', 'monitor_uptime', 'uptime_batch', 'list_incidents', 'get_incident', 'list_maintenance', 'list_notification_channels', 'delivery_log', 'delivery_health', 'list_status_pages', 'recent_events', 'get_status_page', 'list_certificates', 'get_latency_baseline', 'investigate_monitor', 'get_composite_children', 'get_autoscaling_status', 'list_security_findings', 'get_security_overview', 'get_compare_trend', 'search'])
})

test('search_monitors is scoped, bounded and never returns credentials', async () => {
  const body = await content(await mcp(owner.key, 'tools/call', { name: 'search_monitors', arguments: { query: 'mcp-secret-probe', limit: 10 } }))
  assert.equal(body.ok, true)
  assert.equal(body.data.some((m: any) => m.id === monitorId), true)
  assert.equal(body.scope.workspaceId > 0, true)
  const text = JSON.stringify(body)
  for (const secret of ['SECRET-MCP', 'TOP-SECRET', 'basicAuthPass', 'Authorization']) assert.ok(!text.includes(secret), secret)
  const foreign = await content(await mcp(stranger.key, 'tools/call', { name: 'search_monitors', arguments: { query: 'mcp-secret-probe', limit: 10 } }))
  assert.equal(foreign.data.some((m: any) => m.id === monitorId), false)
  const invalid = await mcp(owner.key, 'tools/call', { name: 'search_monitors', arguments: { limit: 1000 } })
  assert.equal((await invalid.json()).error.code, -32602)
})

test('monitor detail, heartbeats and uptime follow the same scope and bounds', async () => {
  const detail = await mcp(owner.key, 'tools/call', { name: 'get_monitor', arguments: { id: monitorId } })
  const detailText = await detail.text(), detailBody = JSON.parse(detailText)
  assert.equal(detailBody.result.isError, false, detailText)
  const foreign = await mcp(stranger.key, 'tools/call', { name: 'get_monitor', arguments: { id: monitorId } })
  assert.equal((await foreign.json()).result.isError, true)
  const heartbeats = await content(await mcp(owner.key, 'tools/call', { name: 'monitor_heartbeats', arguments: { id: monitorId, limit: 5, importantOnly: true } }))
  assert.equal(heartbeats.ok, true)
  assert.equal(heartbeats.data.length <= 5, true)
  const badRange = await mcp(owner.key, 'tools/call', { name: 'monitor_heartbeats', arguments: { id: monitorId, from: '2026-01-02T00:00:00Z', to: '2026-01-01T00:00:00Z' } })
  assert.equal((await badRange.json()).result.isError, true)
  const uptime = await content(await mcp(owner.key, 'tools/call', { name: 'monitor_uptime', arguments: { id: monitorId, period: '24h' } }))
  assert.equal(uptime.data.monitorId, monitorId)
  assert.ok(uptime.data.uptime)
})

test('heartbeat history can page backwards without repeating rows', async () => {
  // 此測試需要真的心跳資料；fixture 建立的是 inactive monitor，不會自動產生心跳。
  const now = Date.now()
  await prisma.heartbeat.deleteMany({ where: { monitorId } })
  for (let index = 0; index < 3; index++) {
    await prisma.heartbeat.create({ data: {
      monitorId, time: new Date(now - (3 - index) * 60_000), status: 1, ping: index,
      msg: 'Up', coverageSeconds: 120,
    } })
  }
  const first = await content(await mcp(owner.key, 'tools/call', { name: 'monitor_heartbeats', arguments: { id: monitorId, limit: 1 } }))
  assert.equal(first.data.length, 1)
  assert.ok(first.oldestId)
  const second = await content(await mcp(owner.key, 'tools/call', { name: 'monitor_heartbeats', arguments: {
    id: monitorId, limit: 10, before: first.oldest, beforeId: first.oldestId,
  } }))
  assert.equal(second.data.some((row: any) => row.id === first.data[0].id), false)
  const invalid = await mcp(owner.key, 'tools/call', { name: 'monitor_heartbeats', arguments: { id: monitorId, beforeId: 'bad' } })
  assert.equal((await invalid.json()).error.code, -32602)
})

test('uptime_batch is bounded and rejects foreign monitor IDs', async () => {
  const body = await content(await mcp(owner.key, 'tools/call', { name: 'uptime_batch', arguments: { ids: [monitorId], period: '24h' } }))
  assert.equal(body.ok, true)
  assert.ok(body.data[String(monitorId)])
  const foreign = await mcp(stranger.key, 'tools/call', { name: 'uptime_batch', arguments: { ids: [monitorId] } })
  assert.equal((await foreign.json()).result.isError, true)
  const oversized = await mcp(owner.key, 'tools/call', { name: 'uptime_batch', arguments: { ids: Array.from({ length: 51 }, (_, index) => index + 1) } })
  assert.equal((await oversized.json()).error.code, -32602)
})

test('incident and maintenance tools are scoped and bounded', async () => {
  const incidents = await content(await mcp(owner.key, 'tools/call', { name: 'list_incidents', arguments: { impact: 'major', limit: 5 } }))
  assert.equal(incidents.ok, true)
  assert.equal(incidents.data.every((row: any) => row.impact === 'major'), true)
  const missing = await mcp(owner.key, 'tools/call', { name: 'get_incident', arguments: { id: 99999999 } })
  assert.equal((await missing.json()).result.isError, true)
  const maintenance = await content(await mcp(owner.key, 'tools/call', { name: 'list_maintenance', arguments: { activeOnly: true, limit: 5 } }))
  assert.equal(maintenance.ok, true)
  assert.equal(maintenance.data.length <= 5, true)
})

test('delivery tools keep the platform-admin boundary and channel DTO stays redacted', async () => {
  for (const name of ['delivery_log', 'delivery_health']) {
    const denied = await mcp(owner.key, 'tools/call', { name, arguments: {} })
    assert.equal((await denied.json()).result.isError, true, name)
  }
  const channels = await content(await mcp(owner.key, 'tools/call', { name: 'list_notification_channels', arguments: { limit: 5 } }))
  assert.equal(channels.ok, true)
  assert.equal(JSON.stringify(channels).includes('resourceSecrets'), false)
})

test('unified search returns bounded results per kind and keeps scope', async () => {
  const body = await content(await mcp(owner.key, 'tools/call', { name: 'search', arguments: { query: 'mcp-secret-probe', kinds: ['monitors', 'events', 'status_pages'], limitPerKind: 2 } }))
  assert.equal(body.ok, true)
  assert.equal(body.query, 'mcp-secret-probe')
  assert.equal(body.results.monitors.some((m: any) => m.id === monitorId), true)
  assert.equal(body.results.status_pages.length <= 2, true)
  assert.equal(Array.isArray(body.results.events), true)
  const denied = await mcp(owner.key, 'tools/call', { name: 'search', arguments: { query: 'x', kinds: ['delivery'] } })
  assert.equal((await denied.json()).result.isError, true)
})

test('recent events stay inside the caller scope', async () => {
  const body = await content(await mcp(owner.key, 'tools/call', { name: 'recent_events', arguments: { limit: 5 } }))
  assert.equal(body.ok, true)
  assert.equal(body.data.length <= 5, true)
  assert.equal(body.data.every((row: any) => typeof row.monitorId === 'number'), true)
})

test('get_status_page returns own page metadata without secrets', async () => {
  const body = await content(await mcp(owner.key, 'tools/call', { name: 'get_status_page', arguments: { slug: statusPageSlug } }))
  assert.equal(body.data.slug, statusPageSlug)
  assert.equal(Array.isArray(body.data.monitors), true)
  assert.equal(Array.isArray(body.data.incidents), true)
  assert.equal(JSON.stringify(body).includes('passwordHash'), false)
  const foreign = await mcp(stranger.key, 'tools/call', { name: 'get_status_page', arguments: { slug: statusPageSlug } })
  assert.equal((await foreign.json()).result.isError, true)
})

test('monitor_overview and list_status_pages stay within the caller scope', async () => {
  const overview = await content(await mcp(owner.key, 'tools/call', { name: 'monitor_overview', arguments: {} }))
  assert.equal(overview.data.total >= 1, true)
  assert.equal(overview.data.up + overview.data.down + overview.data.pending + overview.data.maintenance + overview.data.paused + overview.data.stale, overview.data.total)
  const pages = await content(await mcp(owner.key, 'tools/call', { name: 'list_status_pages', arguments: { limit: 5 } }))
  assert.equal(pages.ok, true)
  assert.equal(pages.data.every((page: any) => page.passwordHash === undefined), true)
})

test('certificate, latency baseline and composite tools stay within the caller scope', async () => {
  const monitor = await prisma.monitor.findUniqueOrThrow({ where: { id: monitorId }, select: { configVersion: true } })
  await prisma.monitor.update({ where: { id: monitorId }, data: { tlsInfo: { validTo: new Date(Date.now() + 5 * 86_400_000).toISOString(), checkedAt: new Date().toISOString(),
    configVersion: monitor.configVersion, valid: true, issuer: 'CN=Test CA', subject: 'CN=mcp.example.com', fingerprint: 'AA:BB', daysRemaining: 99 } } })
  const call = async (key: string, name: string, args: unknown) => {
    const response = await mcp(key, 'tools/call', { name, arguments: args })
    assert.equal(response.status, 200, await response.clone().text())
    return (await response.json()).result
  }
  const certs = JSON.parse((await call(owner.key, 'list_certificates', { filter: 'soon' })).content[0].text)
  assert.equal(certs.data.length, 1)
  assert.equal(certs.data[0].id, monitorId); assert.equal(certs.data[0].commonName, 'mcp.example.com')
  assert.ok(certs.data[0].daysRemaining <= 5, 'recomputed from validTo')
  assert.equal(JSON.stringify(certs).includes('AA:BB'), false, 'no raw fingerprint')
  assert.equal(JSON.parse((await call(stranger.key, 'list_certificates', {})).content[0].text).data.length, 0)

  const baseline = JSON.parse((await call(owner.key, 'get_latency_baseline', { id: monitorId })).content[0].text)
  assert.equal(baseline.data.status, 'insufficient')
  assert.equal(baseline.data.phases.changed, null)
  const investigation = JSON.parse((await call(owner.key, 'investigate_monitor', { id: monitorId })).content[0].text)
  assert.ok(Array.isArray(investigation.data.hints)); assert.equal(investigation.data.monitor.id, monitorId)
  assert.equal((await call(stranger.key, 'investigate_monitor', { id: monitorId })).isError, true)
  assert.equal((await call(stranger.key, 'get_latency_baseline', { id: monitorId })).isError, true)

  const composite = await call(owner.key, 'get_composite_children', { id: monitorId })
  assert.equal(composite.isError, true)
  assert.match(composite.content[0].text, /composite/i)
  assert.equal((await call(stranger.key, 'get_composite_children', { id: monitorId })).isError, true)
})

test('get_autoscaling_status is platform-admin only and reports workers and the queue', async () => {
  const denied = await mcp(owner.key, 'tools/call', { name: 'get_autoscaling_status', arguments: {} })
  assert.equal((await denied.json()).result.isError, true, 'API keys and non-admins are refused')
  const admin = await login('mcp-admin')
  await prisma.user.update({ where: { id: admin.id }, data: { platformAdmin: true } })
  const instanceId = crypto.randomUUID()
  await prisma.workerInstance.create({ data: { instanceId, role: 'worker', concurrency: 8, inflight: 3, metrics: {} } })
  try {
    const response = await request('/api/v1/mcp', { method: 'POST', headers: { cookie: admin.cookie },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_autoscaling_status', arguments: {} } }) })
    const status = await content(response)
    assert.ok(status.data.instances.worker >= 1)
    assert.ok(status.data.capacity >= 8 && status.data.running >= 3)
    assert.ok(status.data.workers.some((row: any) => row.id === instanceId.slice(0, 8) && row.concurrency === 8 && row.inflight === 3))
    for (const key of ['due', 'oldestDueSeconds', 'inflight']) assert.equal(typeof status.data.queue[key], 'number', key)
  } finally {
    await prisma.workerInstance.deleteMany({ where: { instanceId } })
  }
})

test('list_security_findings is scoped and filters by state and severity', async () => {
  const monitor = await prisma.monitor.findUniqueOrThrow({ where: { id: monitorId }, select: { workspaceId: true, environmentId: true } })
  const base = { monitorId, workspaceId: monitor.workspaceId, environmentId: monitor.environmentId, category: 'headers', firstSeenAt: new Date(Date.now() - 10 * 86_400_000), lastSeenAt: new Date() }
  await prisma.securityFindingState.createMany({ data: [
    { ...base, key: 'mcp|high', rule: 'headers.csp.missing', severity: 'high', title: 'CSP missing' },
    { ...base, key: 'mcp|low', rule: 'headers.referrer.missing', severity: 'low', title: 'Referrer missing' },
    { ...base, key: 'mcp|fixed', rule: 'headers.hsts.short', severity: 'medium', title: 'HSTS short', resolvedAt: new Date() },
    { ...base, key: 'mcp|accepted', rule: 'cookies.attributes', severity: 'high', title: 'Cookie flags', triage: 'accepted', triageNote: 'legacy app' },
  ] })
  try {
    const open = await content(await mcp(owner.key, 'tools/call', { name: 'list_security_findings', arguments: { minSeverity: 'medium' } }))
    assert.deepEqual(open.data.map((row: any) => row.key), ['mcp|high'])
    assert.equal(open.data[0].daysOpen, 10)
    const triaged = await content(await mcp(owner.key, 'tools/call', { name: 'list_security_findings', arguments: { state: 'triaged' } }))
    assert.equal(triaged.data[0].triageNote, 'legacy app')
    const all = await content(await mcp(owner.key, 'tools/call', { name: 'list_security_findings', arguments: { state: 'all', monitorId } }))
    assert.equal(all.total, 4)
    const foreign = await content(await mcp(stranger.key, 'tools/call', { name: 'list_security_findings', arguments: { state: 'all' } }))
    assert.equal(foreign.total, 0, 'other workspaces see nothing')
  } finally {
    await prisma.securityFindingState.deleteMany({ where: { key: { startsWith: 'mcp|' } } })
  }
})

test('get_security_overview matches the security page data, filters attention, and is scoped', async () => {
  const monitor = await prisma.monitor.findUniqueOrThrow({ where: { id: monitorId }, select: { userId: true, workspaceId: true, environmentId: true } })
  const created = await prisma.monitor.create({ data: { userId: monitor.userId, workspaceId: monitor.workspaceId, environmentId: monitor.environmentId, name: 'MCP WSA', type: 'website-security-audit', url: 'https://wsa.example.com/', active: false, interval: 3600, body: JSON.stringify({ security: { enabled: true, minScore: 80 } }) } })
  await prisma.visualCheckArtifact.create({ data: { monitorId: created.id, viewportLabel: 'security-report', status: 1, metrics: { score: 60, grade: 'D', riskLevel: 'high', findings: [], host: 'wsa.example.com' } } })
  try {
    const all = await content(await mcp(owner.key, 'tools/call', { name: 'get_security_overview', arguments: {} }))
    const row = all.data.find((item: any) => item.id === created.id)
    assert.ok(row, 'WSA monitor is listed')
    assert.equal(row.grade, 'D'); assert.equal(row.score, 60)
    assert.equal(typeof all.totals.monitors, 'number')
    const attention = await content(await mcp(owner.key, 'tools/call', { name: 'get_security_overview', arguments: { onlyAttention: true } }))
    assert.ok(attention.data.some((item: any) => item.id === created.id), 'score below minScore needs attention')
    const foreign = await content(await mcp(stranger.key, 'tools/call', { name: 'get_security_overview', arguments: {} }))
    assert.ok(!foreign.data.some((item: any) => item.id === created.id), 'other workspaces see nothing')
  } finally {
    await prisma.visualCheckArtifact.deleteMany({ where: { monitorId: created.id } })
    await prisma.monitor.delete({ where: { id: created.id } })
  }
})

test('get_compare_trend parses only scores, is scoped, and rejects other monitor types', async () => {
  const base = await prisma.monitor.findUniqueOrThrow({ where: { id: monitorId }, select: { userId: true, workspaceId: true, environmentId: true } })
  const compare = await prisma.monitor.create({ data: { userId: base.userId, workspaceId: base.workspaceId, environmentId: base.environmentId, name: 'MCP compare', type: 'site-compare', active: false, interval: 3600 } })
  const now = Date.now()
  await prisma.heartbeat.createMany({ data: [
    { monitorId: compare.id, status: 1, time: new Date(now - 3 * 3600_000), ping: 90, msg: 'Compare A 90/B 80 · Δ10 (min 60)' },
    { monitorId: compare.id, status: 0, time: new Date(now - 2 * 3600_000), ping: 70, msg: 'Compare A 70/B 95 · Δ25 (min 60)' },
    { monitorId: compare.id, status: 0, time: new Date(now - 3600_000), ping: 0, msg: 'Compare failed: secret-token-in-error' },
  ] })
  try {
    const trend = await content(await mcp(owner.key, 'tools/call', { name: 'get_compare_trend', arguments: { monitorId: compare.id } }))
    assert.equal(trend.runs, 2)
    assert.equal(trend.aLed, 1)
    assert.deepEqual(trend.latest && [trend.latest.a, trend.latest.b, trend.latest.gap], [70, 95, -25])
    assert.equal(trend.overtakes.length, 1)
    assert.ok(!JSON.stringify(trend).includes('secret-token'), 'raw heartbeat messages are never returned')
    const wrongType = await content(await mcp(owner.key, 'tools/call', { name: 'get_compare_trend', arguments: { monitorId } }))
    assert.equal(wrongType.ok, false)
    const foreign = await content(await mcp(stranger.key, 'tools/call', { name: 'get_compare_trend', arguments: { monitorId: compare.id } }))
    assert.equal(foreign.ok, false, 'other workspaces cannot read it')
  } finally {
    await prisma.monitor.delete({ where: { id: compare.id } })
  }
})
