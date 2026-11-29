import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:32510'
const prisma = new PrismaClient()
const users: number[] = []
let owner: { cookie: string; key: string }, stranger: { cookie: string; key: string }, monitorId: number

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
  assert.equal(response.status, 200, await response.text())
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
  assert.equal(response.status, 200, await response.text())
  monitorId = (await response.json()).data.id
  owner = { cookie: a.cookie, key: await apiKey(a.cookie, 'mcp-owner-key') }
  stranger = { cookie: b.cookie, key: await apiKey(b.cookie, 'mcp-stranger-key') }
})
after(async () => {
  const workspaces = await prisma.workspace.findMany({ where: { personalUserId: { in: users } }, select: { id: true } })
  const ids = workspaces.map(w => w.id)
  await prisma.monitor.deleteMany({ where: { workspaceId: { in: ids } } })
  await prisma.apiKey.deleteMany({ where: { userId: { in: users } } })
  await prisma.workspace.deleteMany({ where: { id: { in: ids } } })
  await prisma.user.deleteMany({ where: { id: { in: users } } })
  await prisma.$disconnect()
})

test('MCP endpoint requires existing API key auth and refuses GET', async () => {
  assert.equal((await mcp(undefined, 'ping')).status, 401)
  assert.equal((await mcp('uk_invalid-key-value-with-32-chars', 'ping')).status, 401)
  const response = await request('/api/v1/mcp')
  assert.equal(response.status, 405)
  assert.equal(response.headers.get('allow'), 'POST')
})

test('initialize and tools/list work with an API key', async () => {
  const init = await mcp(owner.key, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
  const initBody: any = await init.json()
  assert.equal(initBody.result.protocolVersion, '2025-06-18')
  assert.equal(initBody.result.serverInfo.name, 'sealwatch')
  const listed = await mcp(owner.key, 'tools/list')
  const names = ((await listed.json()).result.tools as any[]).map(t => t.name)
  assert.deepEqual(names, ['search_monitors', 'monitor_overview', 'list_status_pages'])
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

test('monitor_overview and list_status_pages stay within the caller scope', async () => {
  const overview = await content(await mcp(owner.key, 'tools/call', { name: 'monitor_overview', arguments: {} }))
  assert.equal(overview.data.total >= 1, true)
  assert.equal(overview.data.up + overview.data.down + overview.data.pending + overview.data.maintenance + overview.data.paused + overview.data.stale, overview.data.total)
  const pages = await content(await mcp(owner.key, 'tools/call', { name: 'list_status_pages', arguments: { limit: 5 } }))
  assert.equal(pages.ok, true)
  assert.equal(pages.data.every((page: any) => page.passwordHash === undefined), true)
})
