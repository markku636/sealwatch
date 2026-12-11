import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { prisma, request, data, user, workspace, cleanup, type Identity, type Scope } from './helpers/http'

// 計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md P1：bruno-suite 監控掛多個既有 collection，
// worker 排程執行、一次檢查一筆心跳、每個 collection 一筆報告（monitor_run_id 對回心跳）。

let owner: Identity, viewer: Identity, scope: Scope, other: Scope
let origin = ''
let flakyFails = false
const notified: any[] = []

const bru = (name: string, seq: number, method: string, path: string, extra = '') =>
  `meta {\n  name: ${name}\n  type: http\n  seq: ${seq}\n}\n\n${method} {\n  url: ${origin}${path}\n  body: none\n  auth: none\n}\n${extra}`
const manifest = (collectionId: string, name: string, files: Array<{ path: string; content: string }>) => ({
  collectionId, name,
  files: [{ path: 'bruno.json', content: JSON.stringify({ name, version: '1', type: 'collection' }) }, ...files],
})

async function createSuite(body: ReturnType<typeof manifest>): Promise<number> {
  const preview = await data(await request('/api/v1/bruno/tests/preview', 'POST', owner, scope, body))
  assert.equal(preview.ok, true, JSON.stringify(preview.issues))
  return (await data(await request('/api/v1/bruno/tests', 'POST', owner, scope, { ...body, digest: preview.digest }))).data.id
}

async function heartbeats(monitorId: number, count: number, timeoutMs = 45000): Promise<any[]> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const rows = await prisma.heartbeat.findMany({ where: { monitorId }, orderBy: { id: 'asc' } })
    if (rows.length >= count) return rows
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${count} heartbeat(s) on monitor ${monitorId}; have ${rows.length}`)
    await new Promise(resolve => setTimeout(resolve, 250))
  }
}

before(async () => {
  const fixture = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/login') return res.end(JSON.stringify({ token: 'fixture-token' }))
    if (req.url === '/list') return res.end(JSON.stringify({ ok: true }))
    if (req.url === '/orders') {
      res.statusCode = flakyFails ? 500 : 200
      return res.end(JSON.stringify({ ok: !flakyFails }))
    }
    if (req.url?.startsWith('/notify')) {
      let raw = ''
      req.on('data', chunk => { raw += chunk })
      req.on('end', () => { notified.push(raw); res.end('{}') })
      return
    }
    res.statusCode = 404
    res.end('{}')
  })
  await new Promise<void>(resolve => fixture.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(fixture.address() as any).port}`
  ;(globalThis as any).__brunoSuiteFixture = fixture
  owner = await user('bruno-suite-owner')
  viewer = await user('bruno-suite-viewer')
  scope = await workspace(owner, 'Bruno suite monitor')
  other = await workspace(owner, 'Bruno suite monitor other')
  await data(await request(`/api/v1/workspaces/${scope.workspaceId}/members`, 'POST', owner, scope, { username: viewer.username, role: 'viewer' }))
})
after(async () => {
  await cleanup([owner, viewer], [scope, other])
  await new Promise<void>(resolve => (globalThis as any).__brunoSuiteFixture.close(() => resolve()))
})

test('bruno-suite monitor runs attached collections in order, reports per collection and alerts on failure', { timeout: 180000 }, async () => {
  const login = await createSuite(manifest('suite-monitor', 'Login flow', [
    { path: 'login.bru', content: bru('Login', 1, 'post', '/login', '\nassert {\n  res.status: eq 200\n}\n') },
    { path: 'list.bru', content: bru('List', 2, 'get', '/list', '\nassert {\n  res.body.ok: eq true\n}\n') },
  ]))
  const checkout = await createSuite(manifest('suite-monitor', 'Checkout', [
    { path: 'order.bru', content: bru('Create order', 1, 'post', '/orders', '\nassert {\n  res.status: eq 200\n}\n') },
  ]))
  const spare = await createSuite(manifest('suite-monitor', 'Spare', [{ path: 'list.bru', content: bru('List', 1, 'get', '/list') }]))
  const channel = (await data(await request('/api/v1/notifications', 'POST', owner, scope, { name: 'Suite channel', type: 'webhook', active: true, config: { url: `${origin}/notify` } }))).data.id
  const body = (suiteIds: number[], onFailure = 'continue') => JSON.stringify({ version: 1, suiteIds, onFailure })

  // 權限、間隔下限、設定驗證
  assert.equal((await request('/api/v1/monitors', 'POST', viewer, scope, { name: 'Nope', type: 'bruno-suite', body: body([login]) })).status, 403)
  assert.equal((await request('/api/v1/monitors', 'POST', owner, scope, { name: 'Too often', type: 'bruno-suite', interval: 60, body: body([login]) })).status, 400)
  assert.equal((await request('/api/v1/monitors', 'POST', owner, scope, { name: 'Empty', type: 'bruno-suite', body: body([]) })).status, 400)
  assert.equal((await request('/api/v1/monitors', 'POST', owner, other, { name: 'Foreign', type: 'bruno-suite', body: body([login]) })).status, 400, '別的 workspace 的 collection 不能掛')

  const created = await data(await request('/api/v1/monitors', 'POST', owner, scope, { name: 'Suite monitor', type: 'bruno-suite', active: true, body: body([login, checkout]), notifications: [channel] }))
  const monitorId = created.data.id
  assert.equal(created.data.interval, 900, '沒給間隔用此型別預設 900 秒')
  assert.equal(created.data.timeout, 110)
  const linked = await prisma.brunoTestSuite.findMany({ where: { monitorId }, orderBy: { position: 'asc' }, select: { id: true, position: true } })
  assert.deepEqual(linked, [{ id: login, position: 0 }, { id: checkout, position: 1 }])
  // 同一個 collection 不能掛到第二個監控
  assert.equal((await request('/api/v1/monitors', 'POST', owner, scope, { name: 'Second', type: 'bruno-suite', body: body([login]) })).status, 400)
  // 編輯頁拿得到 body（只有 id，沒有 secrets）
  const editor = await data(await request(`/api/v1/monitors/${monitorId}`, 'GET', owner, scope))
  assert.deepEqual(JSON.parse(editor.data.body).suiteIds, [login, checkout])
  // 已掛載的 collection：未掛載清單看不到；套件排程一律拒絕
  const unattached = await data(await request('/api/v1/bruno/tests?unattached=1', 'GET', owner, scope))
  assert.deepEqual(unattached.data.map((row: any) => row.id), [spare])
  const all = await data(await request('/api/v1/bruno/tests', 'GET', viewer, scope))
  assert.equal(all.data.find((row: any) => row.id === login).monitorId, monitorId)
  assert.equal((await request(`/api/v1/bruno/tests/${login}`, 'PUT', owner, scope, { scheduleIntervalSec: 300 })).status, 400, '套件沒有自己的排程（P3）')
  await data(await request(`/api/v1/bruno/tests/${login}`, 'PUT', owner, scope, { failFast: true }))

  // 第一次檢查：全部通過＝UP，一筆心跳、兩筆 run 對回這次心跳（新建時排程可能已經領走 → 409 也行）
  assert.ok([200, 409].includes((await request(`/api/v1/monitors/${monitorId}/check-now`, 'POST', owner, scope)).status))
  const [first] = await heartbeats(monitorId, 1)
  assert.equal(first.status, 1, first.msg)
  assert.ok(first.ping > 0)
  assert.equal(first.checkCode, 'SUITE_PASSED')
  assert.match(first.msg, /^2\/2 collections passed · 3 steps · /)
  const runs = await prisma.brunoTestRun.findMany({ where: { monitorId }, orderBy: { id: 'asc' } })
  assert.deepEqual(runs.map(run => [run.suiteId, run.status, run.trigger, run.monitorRunId]), [
    [login, 'pass', 'monitor', first.runId], [checkout, 'pass', 'monitor', first.runId],
  ])
  assert.equal(await prisma.brunoTestStep.count({ where: { runId: { in: runs.map(run => run.id) } } }), 3)

  // 第二個 collection 失敗 → DOWN＋通知（含 collection 與步驟名稱）
  flakyFails = true
  await data(await request(`/api/v1/monitors/${monitorId}/check-now`, 'POST', owner, scope))
  const second = (await heartbeats(monitorId, 2))[1]
  assert.equal(second.status, 0)
  assert.equal(second.checkCode, 'SUITE_FAILED')
  assert.match(second.msg, /1\/2 collections failed · Checkout: step 1 "Create order" HTTP 500/)
  const outbox = await prisma.notificationOutbox.findFirst({ where: { monitorId, eventType: 'status', runId: second.runId } })
  assert.ok(outbox, 'DOWN 寫進通知 outbox')
  assert.match(String((outbox!.payload as any).detail), /Checkout: step 1 "Create order"/)
  assert.ok(!JSON.stringify(outbox!.payload).includes('fixture-token'))
  flakyFails = false

  // 詳情頁報告（GET audit-reports?kind=bruno）：viewer 可讀、依檢查分組、每個 collection 一份逐步報告、不含 secrets／回應內容
  const reports = await data(await request(`/api/v1/monitors/${monitorId}/audit-reports?kind=bruno&limit=20`, 'GET', viewer, scope))
  const byRun = new Map(reports.data.map((check: any) => [check.monitorRunId, check]))
  const failedCheck: any = byRun.get(second.runId), passedCheck: any = byRun.get(first.runId)
  assert.ok(failedCheck && passedCheck, JSON.stringify(reports.data.map((check: any) => check.key)))
  assert.equal(reports.data[0].monitorRunId, second.runId, '最新的檢查排第一')
  assert.equal(failedCheck.status, 'fail')
  assert.equal(failedCheck.trial, false)
  assert.deepEqual(failedCheck.collections.map((item: any) => [item.suiteId, item.name, item.report.status]), [[login, 'Login flow', 'pass'], [checkout, 'Checkout', 'fail']])
  assert.deepEqual(passedCheck.collections.map((item: any) => item.report.steps.length), [2, 1])
  assert.equal(failedCheck.collections[1].report.steps[0].httpStatus, 500)
  assert.equal(failedCheck.collections[1].report.steps[0].name, 'Create order')
  assert.ok(!JSON.stringify(reports).includes('fixture-token'), '不回擷取值或回應內容')
  // 分頁：limit=1 → 下一頁從更早的檢查開始
  const firstPage = await data(await request(`/api/v1/monitors/${monitorId}/audit-reports?kind=bruno&limit=1`, 'GET', owner, scope))
  assert.equal(firstPage.data.length, 1)
  assert.equal(firstPage.page.hasMore, true)
  const nextPage = await data(await request(`/api/v1/monitors/${monitorId}/audit-reports?kind=bruno&limit=1&before=${firstPage.page.nextCursor}`, 'GET', owner, scope))
  assert.notEqual(nextPage.data[0].key, firstPage.data[0].key)
  // scope：別的 workspace 看不到；參數驗證
  assert.equal((await request(`/api/v1/monitors/${monitorId}/audit-reports?kind=bruno`, 'GET', owner, other)).status, 404)
  assert.equal((await request(`/api/v1/monitors/${monitorId}/audit-reports?kind=bruno&limit=21`, 'GET', owner, scope)).status, 400)
  assert.equal((await request(`/api/v1/monitors/${monitorId}/audit-reports?kind=bruno&before=abc`, 'GET', owner, scope)).status, 400)
  assert.equal((await request(`/api/v1/monitors/${monitorId}/audit-reports?before=1`, 'GET', owner, scope)).status, 400, 'before 只給 kind=bruno')
  // collection 深層頁拿得到所屬監控（連回去用）
  assert.deepEqual((await data(await request(`/api/v1/bruno/tests/${checkout}`, 'GET', viewer, scope))).data.monitor, { id: monitorId, name: 'Suite monitor' })

  // 備份（計劃書 P3、§7 Q4）：bruno-suite 帶上 collection，請求字面值換成佔位變數；還原成暫停、沒有 collection 的監控
  const backup = await data(await request('/api/v1/backup/export', 'GET', owner, scope))
  const exported = backup.data.monitors.find((row: any) => row.id === monitorId)
  assert.equal(exported.brunoSuite.onFailure, 'continue')
  assert.deepEqual(exported.brunoSuite.collections.map((item: any) => [item.name, item.files.map((file: any) => file.path)]), [['Login flow', ['login.bru', 'list.bru']], ['Checkout', ['order.bru']]])
  const loginFile = exported.brunoSuite.collections[0].files[0]
  assert.ok(!loginFile.content.includes(origin), '網址換成佔位變數')
  assert.match(loginFile.content, /\{\{step_1_url\}\}/)
  assert.ok(exported.brunoSuite.collections[0].placeholders.includes('step_1_url'))
  assert.ok(!JSON.stringify(backup).includes('fixture-token'))
  const restored = await data(await request('/api/v1/backup/import', 'POST', owner, scope, { data: { version: '1.1', data: { monitors: [{ ...exported, name: 'Restored suite', tagIds: [], notificationIds: [] }] } }, options: {} }))
  assert.deepEqual(restored.results.brunoCollections, { imported: 0, skipped: 2 })
  assert.match(restored.notice, /restored without collections/)
  const restoredRow = await prisma.monitor.findFirstOrThrow({ where: { workspaceId: scope.workspaceId, name: 'Restored suite' } })
  assert.equal(restoredRow.type, 'bruno-suite')
  assert.equal(restoredRow.active, false)
  assert.equal(await prisma.brunoTestSuite.count({ where: { monitorId: restoredRow.id } }), 0)
  assert.deepEqual(JSON.parse((await data(await request(`/api/v1/monitors/${restoredRow.id}`, 'GET', owner, scope))).data.body), { version: 1, suiteIds: [], onFailure: 'continue' })

  // 監控即程式碼：此型別不匯出；計畫／套用回明確的不支援訊息；同名的既有 bruno-suite 監控不能被文件改寫
  const declared = await data(await request('/api/v1/monitoring/export', 'GET', owner, scope))
  assert.ok(!declared.data.monitors.some((row: any) => row.type === 'bruno-suite'))
  const planned = await request('/api/v1/monitoring/plan', 'POST', owner, scope, { version: '1.0', monitors: [{ name: 'As code suite', type: 'bruno-suite', interval: 900 }] })
  assert.equal(planned.status, 400)
  assert.match((await planned.json()).message, /bruno-suite monitors are not supported in monitoring as code/)
  const overwrite = await request('/api/v1/monitoring/apply', 'POST', owner, scope, { document: { version: '1.0', monitors: [{ name: 'Suite monitor', type: 'push' }] } })
  assert.equal(overwrite.status, 400)
  assert.match((await overwrite.json()).message, /cannot be managed as code/)
  assert.equal((await prisma.monitor.findUniqueOrThrow({ where: { id: monitorId } })).type, 'bruno-suite')

  // 編輯：移除一個 collection → 回到未掛載（不刪）；間隔不能改成 60
  assert.equal((await request(`/api/v1/monitors/${monitorId}`, 'PUT', owner, scope, { interval: 60 })).status, 400)
  await data(await request(`/api/v1/monitors/${monitorId}`, 'PUT', owner, scope, { body: body([checkout], 'stop') }))
  assert.equal((await prisma.brunoTestSuite.findUniqueOrThrow({ where: { id: login } })).monitorId, null)
  assert.equal((await prisma.brunoTestSuite.findUniqueOrThrow({ where: { id: checkout } })).position, 0)

  // 複製：不帶 collection、暫停
  const copy = await data(await request(`/api/v1/monitors/${monitorId}/clone`, 'POST', owner, scope))
  assert.equal(copy.data.active, false)
  const copyEditor = await data(await request(`/api/v1/monitors/${copy.data.id}`, 'GET', owner, scope))
  assert.deepEqual(JSON.parse(copyEditor.data.body), { version: 1, suiteIds: [], onFailure: 'stop' })
  assert.equal(await prisma.brunoTestSuite.count({ where: { monitorId: copy.data.id } }), 0)

  // 暫停後「立即檢查」走一次性試跑：跑完、留報告（monitor_run_id 為 NULL）、不寫心跳
  await data(await request(`/api/v1/monitors/${monitorId}/pause`, 'POST', owner, scope))
  // 改設定會重排下一次檢查，暫停前可能又跑了一次；以暫停後的數量為準
  const beatsBeforeTrial = await prisma.heartbeat.count({ where: { monitorId } })
  const trial = await data(await request(`/api/v1/monitors/${monitorId}/check-now`, 'POST', owner, scope))
  assert.equal(trial.data.status, 1, JSON.stringify(trial.data))
  const trialRun = await prisma.brunoTestRun.findFirstOrThrow({ where: { monitorId, suiteId: checkout }, orderBy: { id: 'desc' } })
  assert.equal(trialRun.monitorRunId, null)
  assert.equal(trialRun.trigger, 'monitor')
  assert.equal(await prisma.heartbeat.count({ where: { monitorId } }), beatsBeforeTrial)
  const afterTrial = await data(await request(`/api/v1/monitors/${monitorId}/audit-reports?kind=bruno`, 'GET', owner, scope))
  assert.equal(afterTrial.data[0].trial, true, '試跑沒有 monitor_run_id，自成一組')
  assert.deepEqual(afterTrial.data[0].collections.map((item: any) => item.suiteId), [checkout])

  // 型別改掉 → 全部解除掛載
  const swap = await data(await request('/api/v1/monitors', 'POST', owner, scope, { name: 'Swap', type: 'bruno-suite', active: false, body: body([spare]) }))
  await data(await request(`/api/v1/monitors/${swap.data.id}`, 'PUT', owner, scope, { type: 'push' }))
  assert.equal((await prisma.brunoTestSuite.findUniqueOrThrow({ where: { id: spare } })).monitorId, null)

  // 刪監控 → 掛在底下的 collection 與報告一起刪；已解除掛載的不受影響
  const checkoutRuns = await prisma.brunoTestRun.count({ where: { suiteId: checkout } })
  assert.ok(checkoutRuns >= 2)
  await data(await request(`/api/v1/monitors/${monitorId}`, 'DELETE', owner, scope))
  assert.equal(await prisma.brunoTestSuite.count({ where: { id: checkout } }), 0)
  assert.equal(await prisma.brunoTestRun.count({ where: { suiteId: checkout } }), 0)
  assert.equal(await prisma.brunoTestSuite.count({ where: { id: login } }), 1)
  assert.ok(await prisma.brunoTestRun.count({ where: { suiteId: login } }) >= 1, '解除掛載的 collection 報告保留')
})
