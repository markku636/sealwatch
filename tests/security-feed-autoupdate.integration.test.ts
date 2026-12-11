// 設定 API + 自動更新 poll 的整合測試。
// harness 由主代理以 TEST_PG_ADMIN_URL + 55465 port-forward 啟動 scripts/test-integration.mjs；
// 本檔沿用 helpers/http.ts 的 TEST_BASE_URL，不自行連管理 DB、不寫死 port。
//
// 第 6/7 點驗證方式：直接 import pollSecurityFeedAutoUpdate（相對 import，tsx 可載入），
// 在測試行程呼叫。server plugin 06 每 60s 也在另一行程呼叫同一函式、共用同一個 DB，
// CAS 鎖以 Setting.lastRunAt 為準，因此第 7 點用 race-tolerant 的
// 「兩次 poll 最多一次 ran:true」＋ GET 驗證 lastRunAt/lastResult，證明確實跑過且沒重複執行。
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { prisma, request, data, user, workspace, cleanup, type Identity, type Scope } from './helpers/http'
import { prisma as servicePrisma } from '../server/utils/prisma'
import { pollSecurityFeedAutoUpdate } from '../server/services/security-scan/auto-update'
import { DEFAULT_AUTO_UPDATE_CONFIG } from '../server/services/security-scan/auto-update-config'

const URL = '/api/v1/security-rules/auto-update'
const LAST_RUN_KEY = 'securityFeedAutoUpdateLastRunAt'
const LAST_RESULT_KEY = 'securityFeedAutoUpdateLastResult'
const ALL_KEYS = [
  'securityFeedAutoUpdateEnabled',
  'securityFeedAutoUpdateIntervalHours',
  'securityFeedAutoUpdateSources',
  LAST_RUN_KEY,
  LAST_RESULT_KEY,
  'securityFeedNvdKey',
  'securityFeedGithubToken',
]

const FIVE_SOURCES = ['CISA KEV', 'OSV', 'NVD API 2.0', 'GitHub Advisory', 'OWASP Top 10', 'EUVD', 'CIRCL']
// 沒存過設定時的預設來源（常用必要的四個）
const DEFAULT_SOURCES = ['CISA KEV', 'NVD API 2.0', 'OWASP Top 10', 'EUVD']
const validConfig = { enabled: true, intervalHours: 12, sources: ['CISA KEV', 'OWASP Top 10'] }
const disabledConfig = { enabled: false, intervalHours: 24, sources: FIVE_SOURCES }

let owner: Identity, viewer: Identity, scope: Scope

function assertNoKeyContent(raw: string, body: any) {
  assert.equal(body.ok, true)
  const d = body.data
  assert.equal(typeof d.nvdApiKeyConfigured, 'boolean')
  assert.equal(typeof d.githubTokenConfigured, 'boolean')
  // 回應只含約定的六個欄位，沒有 value / 金鑰欄位，永不回傳金鑰內容。
  assert.deepEqual(Object.keys(d).sort(),
    ['config', 'configured', 'githubTokenConfigured', 'lastResult', 'lastRunAt', 'nvdApiKeyConfigured'].sort())
  for (const forbidden of ['value', 'nvdApiKey', 'githubToken', 'securityFeedNvdKey', 'securityFeedGithubToken']) {
    assert.ok(!(forbidden in d), `不得回傳 ${forbidden} 欄位`)
  }
  assert.ok(!raw.includes('enc:v1:'), '不得回傳加密金鑰內容')
}

before(async () => {
  // 全域 Setting 沒有 workspace 隔離：先清成乾淨預設，避免其他測試／plugin 留下狀態。
  await prisma.setting.deleteMany({ where: { key: { in: ALL_KEYS } } })
  owner = await user('auto-update-owner')
  scope = await workspace(owner, 'Auto update settings')
  viewer = await user('auto-update-viewer')
  await data(await request('/api/v1/workspaces/' + scope.workspaceId + '/members', 'POST', owner, scope, { username: viewer.username, role: 'viewer' }))
})

after(async () => {
  // cleanup 前先關掉自動更新並清掉全域設定，避免影響同 DB 的後續測試。
  await prisma.setting.deleteMany({ where: { key: { in: ALL_KEYS } } })
  await cleanup([owner, viewer], [scope])
  await servicePrisma.$disconnect()
})

test('1+2. owner + viewer 成員；GET 回預設值／空狀態且永不回傳金鑰內容', async () => {
  const res = await request(URL, 'GET', owner, scope)
  const raw = await res.text()
  assert.equal(res.status, 200, raw)
  const body = JSON.parse(raw)
  assertNoKeyContent(raw, body)
  assert.deepEqual(body.data.config, DEFAULT_AUTO_UPDATE_CONFIG)
  assert.equal(body.data.config.enabled, false)
  assert.equal(body.data.config.intervalHours, 24)
  assert.deepEqual(body.data.config.sources, DEFAULT_SOURCES)
  assert.equal(body.data.configured, false, '沒存過來源設定')
  assert.equal(body.data.lastRunAt, null)
  assert.equal(body.data.lastResult, null)

  // 真的寫一組金鑰值，確認回應仍只有 boolean、不洩漏內容。
  const sentinel = 'AUTO_UPDATE_SENTINEL_' + Date.now()
  await prisma.setting.upsert({
    where: { key: 'securityFeedNvdKey' },
    update: { value: sentinel, type: 'string' },
    create: { key: 'securityFeedNvdKey', value: sentinel, type: 'string' },
  })
  const raw2 = await (await request(URL, 'GET', owner, scope)).text()
  assert.equal(JSON.parse(raw2).data.nvdApiKeyConfigured, true)
  assert.ok(!raw2.includes(sentinel), 'GET 不得回傳金鑰內容')
  assertNoKeyContent(raw2, JSON.parse(raw2))
  await prisma.setting.delete({ where: { key: 'securityFeedNvdKey' } })
})

test('3. PUT 合法 payload 寫入並由 GET 讀回', async () => {
  const saved = await data(await request(URL, 'PUT', owner, scope, validConfig))
  assert.equal(saved.ok, true)
  assert.deepEqual(saved.data.config, validConfig)
  const read = await data(await request(URL, 'GET', owner, scope))
  assert.deepEqual(read.data.config, validConfig)
  assert.equal(read.data.configured, true, '存過之後 configured=true，前端沿用已存的來源')
})

test('4. PUT 非法 body 回 400（多餘欄位／非法 interval／空 sources／未知來源）', async () => {
  const bad = [
    { ...validConfig, extra: 'nope' },
    { ...validConfig, intervalHours: 5 },
    { ...validConfig, sources: [] },
    { ...validConfig, sources: ['UNKNOWN_SOURCE'] },
  ]
  for (const payload of bad) {
    assert.equal((await request(URL, 'PUT', owner, scope, payload)).status, 400, JSON.stringify(payload))
  }
})

test('5. viewer 可讀不可寫', async () => {
  assert.equal((await request(URL, 'PUT', viewer, scope, validConfig)).status, 403)
  const res = await request(URL, 'GET', viewer, scope)
  const raw = await res.text()
  assert.equal(res.status, 200, raw)
  assertNoKeyContent(raw, JSON.parse(raw))
})

test('6. enabled=false 時 poll 是 no-op，lastRunAt 不被建立／改動', async () => {
  // 先關掉自動更新（縮短 enabled:true 視窗），plugin 之後也只會 no-op。
  await data(await request(URL, 'PUT', owner, scope, disabledConfig))
  await prisma.setting.deleteMany({ where: { key: { in: [LAST_RUN_KEY, LAST_RESULT_KEY] } } })
  assert.equal(await prisma.setting.findUnique({ where: { key: LAST_RUN_KEY } }), null)

  const first = await pollSecurityFeedAutoUpdate()
  assert.equal(first.ran, false)
  assert.equal(await prisma.setting.findUnique({ where: { key: LAST_RUN_KEY } }), null)

  // 既有的舊值也不得被改動。
  const old = '2000-01-01T00:00:00.000Z'
  await prisma.setting.upsert({
    where: { key: LAST_RUN_KEY },
    update: { value: old },
    create: { key: LAST_RUN_KEY, value: old, type: 'string' },
  })
  const second = await pollSecurityFeedAutoUpdate()
  assert.equal(second.ran, false)
  assert.equal((await prisma.setting.findUnique({ where: { key: LAST_RUN_KEY } }))?.value, old)
})

test('7. 到期後連續兩次 poll 最多生效一次（race-tolerant）', async () => {
  // 先把 lastRunAt 設成很舊（此時設定仍為 disabled，plugin 只會 no-op），
  // 再短暫開啟，讓 enabled:true 視窗儘量短；sources 只用不打外部網路的 OWASP Top 10。
  const old = '2000-01-01T00:00:00.000Z'
  await prisma.setting.upsert({
    where: { key: LAST_RUN_KEY },
    update: { value: old },
    create: { key: LAST_RUN_KEY, value: old, type: 'string' },
  })
  await data(await request(URL, 'PUT', owner, scope, { enabled: true, intervalHours: 6, sources: ['OWASP Top 10'] }))

  const runs = [await pollSecurityFeedAutoUpdate(), await pollSecurityFeedAutoUpdate()]
  assert.ok(runs.every(r => typeof r.ran === 'boolean'))
  // server plugin 06 可能先搶到 CAS 鎖 → 兩次都 ran:false 也算「沒有重複執行」的正確證據。
  assert.ok(runs.filter(r => r.ran).length <= 1, '兩次 poll 不得都生效')

  // 用 GET 證明「確實跑過一次」：lastRunAt 近期 ISO + lastResult 物件。
  // plugin 若搶到鎖可能還在收尾，故短暫重試，不假造結果。
  const deadline = Date.now() + 15000
  let status: any
  do {
    status = (await data(await request(URL, 'GET', owner, scope))).data
    const ts = Date.parse(status.lastRunAt || '')
    if (Number.isFinite(ts) && Date.now() - ts < 5 * 60_000 && status.lastResult && typeof status.lastResult === 'object') break
    await new Promise(r => setTimeout(r, 100))
  } while (Date.now() < deadline)
  assert.ok(status.lastRunAt, 'lastRunAt 應有值')
  assert.ok(Date.now() - Date.parse(status.lastRunAt) < 5 * 60_000, 'lastRunAt 應為近期 ISO 字串')
  assert.ok(status.lastResult && typeof status.lastResult === 'object', 'lastResult 應為物件')

  // 關掉自動更新，縮短 enabled:true 視窗。
  await data(await request(URL, 'PUT', owner, scope, disabledConfig))
})

test('8. GET 讀回最後一次執行結果的完整欄位', async () => {
  const body = await data(await request(URL, 'GET', owner, scope))
  assert.ok(body.data.lastRunAt)
  const r = body.data.lastResult
  assert.ok(r && typeof r === 'object')
  for (const field of ['at', 'durationMs', 'workspaces', 'sources', 'created', 'updated', 'errors']) {
    assert.ok(field in r, 'lastResult 缺少 ' + field)
  }
  assert.equal(typeof r.at, 'string')
  for (const field of ['durationMs', 'workspaces', 'created', 'updated']) {
    assert.equal(typeof r[field], 'number')
  }
  assert.ok(Array.isArray(r.sources))
  assert.ok(Array.isArray(r.errors))
})
