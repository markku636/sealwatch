import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prisma, request, data, user, workspace, cleanup, type Identity, type Scope } from './helpers/http'
import { BACKFILL_KEY, backfillBrunoSuiteMonitors, backfillPlan, runBrunoSuiteBackfill } from '../server/services/bruno/suite-monitor-backfill'

// 計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md P3／§5.3：舊的 Bruno 測試套件啟動時一次轉成 bruno-suite 監控。
// harness 啟動時已經跑過一次（當時沒有套件）並寫了設定鍵；這裡先刪設定鍵，模擬「升級前留下的套件」。
// 隔離的測試資料庫，回填會轉換所有未掛載的套件，所以斷言只看本測試建立的。
test('legacy Bruno suites become bruno-suite monitors once, keeping their schedule', { timeout: 120000 }, async () => {
  let owner: Identity | undefined, outsider: Identity | undefined, scope: Scope | undefined
  try {
    owner = await user('bruno-backfill-owner')
    outsider = await user('bruno-backfill-gone')
    scope = await workspace(owner, 'Bruno backfill')
    const manifest = (name: string) => ({ collectionId: 'legacy', name, files: [
      { path: 'bruno.json', content: JSON.stringify({ name, version: '1', type: 'collection' }) },
      { path: 'ping.bru', content: 'meta {\n  name: Ping\n  type: http\n  seq: 1\n}\n\nget {\n  url: https://example.com/ping\n  body: none\n  auth: none\n}\n' },
    ] })
    const createSuite = async (name: string): Promise<number> => {
      const preview = await data(await request('/api/v1/bruno/tests/preview', 'POST', owner, scope, manifest(name)))
      return (await data(await request('/api/v1/bruno/tests', 'POST', owner, scope, { ...manifest(name), digest: preview.digest }))).data.id
    }
    const hourly = await createSuite('Hourly legacy')
    const manual = await createSuite('Manual legacy')
    const orphan = await createSuite('Creator left')
    const attached = await createSuite('Already attached')
    const existing = (await data(await request('/api/v1/monitors', 'POST', owner, scope, { name: 'Existing suite monitor', type: 'bruno-suite', active: false,
      body: JSON.stringify({ version: 1, suiteIds: [attached] }) }))).data.id
    // 舊版的排程欄位：API 已不收，直接寫資料表模擬升級前的狀態
    await prisma.brunoTestSuite.update({ where: { id: hourly }, data: { scheduleIntervalSec: 3600, nextRunAt: new Date() } })
    await prisma.brunoTestSuite.update({ where: { id: orphan }, data: { createdBy: outsider.id, scheduleIntervalSec: 300 } })
    const channel = (await data(await request('/api/v1/notifications', 'POST', owner, scope, { name: 'Default channel', type: 'webhook', active: true, config: { url: 'https://example.com/hook' } }))).data.id
    await prisma.notification.update({ where: { id: channel }, data: { isDefault: true } })

    assert.deepEqual(backfillPlan({ scheduleIntervalSec: 3600 }), { active: true, interval: 3600 })
    assert.deepEqual(backfillPlan({ scheduleIntervalSec: 60 }), { active: true, interval: 300 }, '不足 300 秒拉到最小間隔')
    assert.deepEqual(backfillPlan({ scheduleIntervalSec: null }), { active: false, interval: 900 })

    await prisma.setting.deleteMany({ where: { key: BACKFILL_KEY } })
    const mine = { workspaceId: scope.workspaceId, type: 'bruno-suite' }

    // 1. 中途失敗 → 整批回滾：沒有新監控、沒有設定鍵、舊排程欄位原封不動、只記 log 不丟例外
    const logged: unknown[] = []
    const failing: any = {
      $transaction: (fn: (tx: any) => Promise<unknown>, options: unknown) => prisma.$transaction((tx: any) => fn(new Proxy(tx, {
        get: (target, key) => key === 'monitorNotification' ? { createMany: async () => { throw new Error('simulated failure') } } : target[key],
      })), options as any),
    }
    assert.equal(await runBrunoSuiteBackfill(failing, { info: () => {}, error: (...args: unknown[]) => logged.push(args) }), null)
    assert.equal(logged.length, 1)
    assert.equal(await prisma.monitor.count({ where: mine }), 1, '只有測試前建立的那個監控')
    assert.equal(await prisma.setting.count({ where: { key: BACKFILL_KEY } }), 0)
    assert.equal((await prisma.brunoTestSuite.findUniqueOrThrow({ where: { id: hourly } })).scheduleIntervalSec, 3600)

    // 2. 正常回填
    const result = await backfillBrunoSuiteMonitors(prisma)
    assert.equal(result.status, 'done')
    const entry = (suiteId: number) => result.converted.find(row => row.suiteId === suiteId)
    assert.ok(entry(hourly) && entry(manual) && entry(orphan), JSON.stringify(result))
    assert.equal(entry(attached), undefined, '已掛載的不動')
    const suites = await prisma.brunoTestSuite.findMany({ where: { id: { in: [hourly, manual, orphan, attached] } }, orderBy: { id: 'asc' } })
    for (const suite of suites) {
      assert.equal(suite.scheduleIntervalSec, null, `${suite.name}: 舊排程欄位清空`)
      assert.equal(suite.nextRunAt, null)
    }
    assert.equal(suites.find(row => row.id === attached)!.monitorId, existing)
    const monitorOf = async (suiteId: number) => prisma.monitor.findUniqueOrThrow({ where: { id: entry(suiteId)!.monitorId }, include: { monitorNotifications: true } })
    const hourlyMonitor = await monitorOf(hourly)
    assert.equal(hourlyMonitor.type, 'bruno-suite')
    assert.equal(hourlyMonitor.name, 'Hourly legacy')
    assert.equal(hourlyMonitor.active, true, '有排程 → 啟用')
    assert.equal(hourlyMonitor.interval, 3600, '沿用原間隔')
    assert.equal(hourlyMonitor.timeout, 110)
    assert.equal(hourlyMonitor.maxretries, 0)
    assert.equal(hourlyMonitor.userId, owner.id)
    assert.equal(hourlyMonitor.environmentId, scope.environmentId)
    assert.ok(hourlyMonitor.nextCheckAt, '會被 worker 排程')
    assert.deepEqual(hourlyMonitor.monitorNotifications.map(row => row.notificationId), [channel], '掛上預設通知頻道')
    assert.equal(suites.find(row => row.id === hourly)!.monitorId, hourlyMonitor.id)
    const manualMonitor = await monitorOf(manual)
    assert.equal(manualMonitor.active, false, '手動 → 暫停')
    assert.equal(manualMonitor.interval, 900)
    const orphanMonitor = await monitorOf(orphan)
    assert.equal(orphanMonitor.userId, owner.id, '建立者不在 workspace → 改用 owner')
    assert.equal(orphanMonitor.interval, 300)
    // body 是 API 會讀到的設定（編輯頁還原清單用）
    const editor = await data(await request(`/api/v1/monitors/${hourlyMonitor.id}`, 'GET', owner, scope))
    assert.deepEqual(JSON.parse(editor.data.body), { version: 1, suiteIds: [hourly], onFailure: 'continue' })
    const setting = await prisma.setting.findUniqueOrThrow({ where: { key: BACKFILL_KEY } })
    assert.ok(JSON.parse(setting.value!).converted.some((row: any) => row.monitorId === hourlyMonitor.id), '設定鍵記下建立的監控 id')

    // 3. 再跑：不再轉換（包括之後從監控移除、回到未掛載的 collection）
    await data(await request(`/api/v1/monitors/${manualMonitor.id}`, 'PUT', owner, scope, { type: 'push' }))
    assert.equal((await prisma.brunoTestSuite.findUniqueOrThrow({ where: { id: manual } })).monitorId, null)
    const before = await prisma.monitor.count({ where: mine })
    assert.equal((await backfillBrunoSuiteMonitors(prisma)).status, 'already-done')
    assert.equal(await prisma.monitor.count({ where: mine }), before)
    assert.equal((await prisma.brunoTestSuite.findUniqueOrThrow({ where: { id: manual } })).monitorId, null, '移除的 collection 不會被再建監控')

    // 4. 多個 pod 同時啟動：advisory lock＋設定鍵，只轉一次
    await prisma.setting.deleteMany({ where: { key: BACKFILL_KEY } })
    const late = await createSuite('Late legacy')
    const results = await Promise.all([backfillBrunoSuiteMonitors(prisma), backfillBrunoSuiteMonitors(prisma), backfillBrunoSuiteMonitors(prisma)])
    assert.equal(results.filter(row => row.status === 'done').length, 1, JSON.stringify(results.map(row => row.status)))
    assert.equal(await prisma.monitor.count({ where: { workspaceId: scope.workspaceId, type: 'bruno-suite', name: 'Late legacy' } }), 1)
    assert.ok((await prisma.brunoTestSuite.findUniqueOrThrow({ where: { id: late } })).monitorId)
  } finally {
    if (owner && outsider && scope) await cleanup([owner, outsider], [scope])
  }
})
