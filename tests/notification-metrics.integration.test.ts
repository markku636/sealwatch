import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { user, workspace, cleanup, request, prisma, type Identity, type Scope } from './helpers/http'
import { exportMetrics } from '../server/utils/metrics-exporter'
import { chartQueueQuery } from './helpers/helm-autoscaling'

async function seed(scope: Scope, owner: Identity, status: string, createdAt: Date, payload: unknown, db: any = prisma, nextAttemptAt?: Date) {
  const channel = await db.notification.create({ data: {
    name: `Metrics ${status} ${randomUUID().slice(0, 6)}`, type: 'webhook', active: false,
    config: { url: 'http://127.0.0.1:1/notify' }, workspaceId: scope.workspaceId, userId: owner.id,
  } })
  const monitor = await db.monitor.create({ data: {
    name: `Metrics target ${randomUUID().slice(0, 6)}`, type: 'http', url: 'http://127.0.0.1:1/', active: false,
    workspaceId: scope.workspaceId, environmentId: scope.environmentId, userId: owner.id,
  } })
  await db.notificationOutbox.create({ data: {
    runId: randomUUID(), eventType: 'status', status, attempts: 1,
    notificationId: channel.id, workspaceId: scope.workspaceId, environmentId: scope.environmentId,
    monitorId: monitor.id, payload: payload as any, createdAt,
    nextAttemptAt: nextAttemptAt || new Date(Date.now() + 3_600_000),
  } })
}

test('scoped metrics expose outbox health without tenant leakage or secrets', { timeout: 60000 }, async () => {
  let owner: Identity | undefined, scope: Scope | undefined
  try {
    owner = await user('metrics-outbox')
    scope = await workspace(owner, 'Metrics outbox')
    const secret = 'METRICS_SECRET_NEVER_EXPORT'
    await seed(scope, owner, 'pending', new Date(Date.now() - 120_000), { token: secret })
    await seed(scope, owner, 'dead', new Date(Date.now() - 60_000), {})
    const otherEnv = await prisma.environment.create({ data: { name: 'other', workspaceId: scope.workspaceId } })
    await seed({ ...scope, environmentId: otherEnv.id }, owner, 'pending', new Date(Date.now() - 10 * 86_400_000), {})
    const otherOwner = await user('metrics-other')
    const otherScope = await workspace(otherOwner, 'Metrics other workspace')
    await seed(otherScope, otherOwner, 'dead', new Date(), {})

    const response = await request('/api/v1/metrics', 'GET', owner, scope)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') || '', /text\/plain/)
    const text = await response.text()
    assert.match(text, /uptime_kuma_notification_outbox\{status="pending"\} 1/)
    assert.match(text, /uptime_kuma_notification_outbox\{status="dead"\} 1/)
    assert.match(text, /uptime_kuma_notification_outbox\{status="delivered"\} 0/)
    const oldest = Number(/uptime_kuma_notification_outbox_oldest_unfinished_seconds (\d+)/.exec(text)?.[1])
    assert.ok(oldest >= 100 && oldest <= 600, `oldest=${oldest}`)
    const dueOldest = Number(/uptime_kuma_notification_outbox_oldest_due_seconds (\d+)/.exec(text)?.[1])
    assert.equal(dueOldest, 0)
    assert.equal(text.includes(secret), false)
    assert.equal(/url=|hostname=|token=/.test(text), false)
  } finally {
    if (owner && scope) await cleanup([owner], [scope])
  }
})


test('due backlog gauge counts only overdue, unleashed rows', { timeout: 60000 }, async () => {
  let owner: Identity | undefined, scope: Scope | undefined
  try {
    owner = await user('metrics-due')
    scope = await workspace(owner, 'Metrics due')
    await prisma.$transaction(async tx => {
      await seed(scope!, owner!, 'pending', new Date(Date.now() - 300_000), {}, tx, new Date(Date.now() - 30_000))
      const text = await exportMetrics(scope, tx)
      const due = Number(/uptime_kuma_notification_outbox_oldest_due_seconds (\d+)/.exec(text)?.[1])
      const age = Number(/uptime_kuma_notification_outbox_oldest_unfinished_seconds (\d+)/.exec(text)?.[1])
      assert.ok(due >= 20 && due < 120, `due=${due}`)
      assert.ok(age >= 290, `age=${age}`)
      throw new Error('ROLLBACK_FIXTURE')
    }).catch(error => { if (!(error instanceof Error) || error.message !== 'ROLLBACK_FIXTURE') throw error })
  } finally {
    if (owner && scope) await cleanup([owner], [scope])
  }
})

test('P1 queue gauges count due, unleased scheduled checks in real PostgreSQL', { timeout: 60000 }, async () => {
  let owner: Identity | undefined, scope: Scope | undefined
  try {
    owner = await user('metrics-queue')
    scope = await workspace(owner, 'Metrics queue')
    const s = scope, o = owner
    // 在交易內建立、在同一交易內讀：worker（APP_ROLE=all）看不到未提交的列，不會搶先認領
    const result = await prisma.$transaction(async tx => {
      const base = { url: 'http://127.0.0.1:1/', workspaceId: s.workspaceId, environmentId: s.environmentId, userId: o.id }
      const ago = (ms: number) => new Date(Date.now() - ms)
      await tx.monitor.create({ data: { ...base, name: 'due 90s', type: 'http', active: true, nextCheckAt: ago(90_000) } })
      await tx.monitor.create({ data: { ...base, name: 'due 10s', type: 'http', active: true, nextCheckAt: ago(10_000) } })
      await tx.monitor.create({ data: { ...base, name: 'leased', type: 'http', active: true, nextCheckAt: ago(30_000), leaseUntil: new Date(Date.now() + 60_000), leaseOwner: 'w1' } })
      await tx.monitor.create({ data: { ...base, name: 'expired lease', type: 'http', active: true, nextCheckAt: ago(5_000), leaseUntil: ago(1_000), leaseOwner: 'w2' } })
      await tx.monitor.create({ data: { ...base, name: 'future', type: 'http', active: true, nextCheckAt: new Date(Date.now() + 60_000) } })
      await tx.monitor.create({ data: { ...base, name: 'paused', type: 'http', active: false, nextCheckAt: ago(600_000) } })
      await tx.monitor.create({ data: { ...base, name: 'push', type: 'push', active: true, nextCheckAt: ago(600_000) } })
      // P2：chart 的 KEDA postgresql 查詢在同一份資料上必須算出同樣的數字（加上範圍條件，避開其他測試的列）
      const scopedQuery = chartQueueQuery() + ` AND workspace_id=${Number(s.workspaceId)} AND environment_id=${Number(s.environmentId)}`
      const keda: any[] = await tx.$queryRawUnsafe(scopedQuery)
      return { metrics: await exportMetrics(s, tx), keda: Number(keda[0]?.count) }
    })
    assert.equal(result.keda, 3, 'KEDA query counts the same due rows as sealwatch_due_now')
    const text = result.metrics
    assert.match(text, /^sealwatch_due_now 3$/m, 'due 90s, due 10s and the expired lease; not leased/future/paused/push')
    const oldest = Number(/^sealwatch_oldest_due_seconds (\d+)$/m.exec(text)?.[1])
    assert.ok(oldest >= 89 && oldest <= 120, `oldest due ≈ 90s, got ${oldest}`)
    assert.match(text, /^sealwatch_inflight 1$/m)
  } finally {
    if (owner && scope) await cleanup([owner], [scope])
  }
})
