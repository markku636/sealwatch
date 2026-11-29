import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { user, workspace, cleanup, request, data, prisma, type Identity, type Scope } from './helpers/http'

async function seedDead(scope: Scope, owner: Identity, count: number) {
  const monitor = await prisma.monitor.create({ data: {
    name: 'Bulk retry target', type: 'http', url: 'http://127.0.0.1:1/', active: false,
    workspaceId: scope.workspaceId, environmentId: scope.environmentId, userId: owner.id,
  } })
  const channel = await prisma.notification.create({ data: {
    name: 'Bulk retry channel', type: 'webhook', active: true, isDefault: false,
    config: { url: 'http://127.0.0.1:1/notify' }, workspaceId: scope.workspaceId, userId: owner.id,
  } })
  const rows = Array.from({ length: count }, () => ({
    runId: randomUUID(), eventType: 'down', status: 'dead', attempts: 5, errorCode: 'WEBHOOK_FAILED',
    notificationId: channel.id, workspaceId: scope.workspaceId, environmentId: scope.environmentId,
    monitorId: monitor.id, payload: {},
  }))
  await prisma.notificationOutbox.createMany({ data: rows })
  return { monitor, channel }
}

test('bulk retry of dead deliveries is admin-only, bounded and rate limited', { timeout: 60000 }, async () => {
  let owner: Identity | undefined, scope: Scope | undefined
  try {
    owner = await user('bulk-retry')
    scope = await workspace(owner, 'Bulk retry')
    await seedDead(scope, owner, 3)

    const forbidden = await request('/api/v1/notifications/outbox/retry-dead', 'POST', owner, scope, {})
    assert.equal(forbidden.status, 403)

    await prisma.user.update({ where: { id: owner.id }, data: { platformAdmin: true } })
    const first = await data(await request('/api/v1/notifications/outbox/retry-dead', 'POST', owner, scope, {}))
    assert.equal(first.data.queued, 3)
    const replayed = await prisma.notificationOutbox.findMany({ where: { workspaceId: scope.workspaceId, status: 'pending' } })
    assert.equal(replayed.length, 3)
    assert.ok(replayed.every(row => row.attempts === 0 && row.errorCode === null))

    // 105 more dead rows, one call must cap at 100.
    await seedDead(scope, owner, 105)
    const capped = await data(await request('/api/v1/notifications/outbox/retry-dead', 'POST', owner, scope, {}))
    assert.equal(capped.data.queued, 100)
    const remaining = await prisma.notificationOutbox.count({ where: { workspaceId: scope.workspaceId, status: 'dead' } })
    assert.equal(remaining, 5)

    for (let i = 0; i < 3; i++) await request('/api/v1/notifications/outbox/retry-dead', 'POST', owner, scope, {})
    const limited = await request('/api/v1/notifications/outbox/retry-dead', 'POST', owner, scope, {})
    assert.equal(limited.status, 429)
  } finally {
    if (owner && scope) await cleanup([owner], [scope])
  }
})
