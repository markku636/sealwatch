import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { user, workspace, cleanup, request, prisma, type Identity, type Scope } from './helpers/http'

async function seed(scope: Scope, owner: Identity, status: string, createdAt: Date, payload: unknown) {
  const channel = await prisma.notification.create({ data: {
    name: `Metrics ${status} ${randomUUID().slice(0, 6)}`, type: 'webhook', active: false,
    config: { url: 'http://127.0.0.1:1/notify' }, workspaceId: scope.workspaceId, userId: owner.id,
  } })
  const monitor = await prisma.monitor.create({ data: {
    name: `Metrics target ${randomUUID().slice(0, 6)}`, type: 'http', url: 'http://127.0.0.1:1/', active: false,
    workspaceId: scope.workspaceId, environmentId: scope.environmentId, userId: owner.id,
  } })
  await prisma.notificationOutbox.create({ data: {
    runId: randomUUID(), eventType: 'status', status, attempts: 1,
    notificationId: channel.id, workspaceId: scope.workspaceId, environmentId: scope.environmentId,
    monitorId: monitor.id, payload: payload as any, createdAt,
    nextAttemptAt: new Date(Date.now() + 3_600_000),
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
    assert.equal(text.includes(secret), false)
    assert.equal(/url=|hostname=|token=/.test(text), false)
  } finally {
    if (owner && scope) await cleanup([owner], [scope])
  }
})
