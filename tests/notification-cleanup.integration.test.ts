import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { user, workspace, cleanup, request, data, prisma, type Identity, type Scope } from './helpers/http'

test('delivery log cleanup is admin-only, dry-run by default and bounded', { timeout: 60000 }, async () => {
  let owner: Identity | undefined, scope: Scope | undefined
  try {
    owner = await user('outbox-cleanup')
    scope = await workspace(owner, 'Outbox cleanup')
    const channel = await prisma.notification.create({ data: {
      name: 'Cleanup channel', type: 'webhook', active: true,
      config: { url: 'http://127.0.0.1:1/notify' }, workspaceId: scope.workspaceId, userId: owner.id,
    } })
    const monitor = await prisma.monitor.create({ data: {
      name: 'Cleanup target', type: 'http', url: 'http://127.0.0.1:1/', active: false,
      workspaceId: scope.workspaceId, environmentId: scope.environmentId, userId: owner.id,
    } })
    const old = new Date(Date.now() - 100 * 86_400_000)
    await prisma.notificationOutbox.createMany({ data: Array.from({ length: 3 }, () => ({
      runId: randomUUID(), eventType: 'status', status: 'delivered', attempts: 1,
      notificationId: channel.id, workspaceId: scope.workspaceId, environmentId: scope.environmentId,
      monitorId: monitor.id, payload: {}, createdAt: old, completedAt: old,
    })) })

    const forbidden = await request('/api/v1/notifications/outbox/cleanup', 'POST', owner, scope, { olderThanDays: 90 })
    assert.equal(forbidden.status, 403)

    await prisma.user.update({ where: { id: owner.id }, data: { platformAdmin: true } })
    const preview = await data(await request('/api/v1/notifications/outbox/cleanup', 'POST', owner, scope, { olderThanDays: 90 }))
    assert.equal(preview.data.dryRun, true)
    assert.equal(preview.data.matched, 3)
    assert.equal(await prisma.notificationOutbox.count({ where: { workspaceId: scope.workspaceId } }), 3)

    const applied = await data(await request('/api/v1/notifications/outbox/cleanup', 'POST', owner, scope, { olderThanDays: 90, confirm: 'CLEAN' }))
    assert.equal(applied.data.dryRun, false)
    assert.equal(applied.data.deleted, 3)
    assert.equal(await prisma.notificationOutbox.count({ where: { workspaceId: scope.workspaceId } }), 0)

    const bad = await request('/api/v1/notifications/outbox/cleanup', 'POST', owner, scope, { olderThanDays: 1, confirm: 'CLEAN' })
    assert.equal(bad.status, 400)
  } finally {
    if (owner && scope) await cleanup([owner], [scope])
  }
})
