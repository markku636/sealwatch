import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportMetrics } from '../server/utils/metrics-exporter'

function fakeDb(rows: any[], outbox: any[], seconds = 0, dueSeconds = 0) {
  const calls: any[] = []
  return {
    calls,
    $queryRaw: async (sql: any) => {
      const text = String(sql?.strings?.join('') || sql || '')
      calls.push(text)
      if (text.includes('notification_outbox') && text.includes('GROUP BY status')) return outbox
      if (text.includes('notification_outbox')) return [{ seconds: BigInt(seconds), dueSeconds: BigInt(dueSeconds) }]
      return rows
    },
  }
}

test('metrics always expose five outbox statuses and both age gauges', async () => {
  const text = await exportMetrics(undefined, fakeDb([], [], 0))
  for (const status of ['pending', 'processing', 'delivered', 'cancelled', 'dead']) {
    assert.match(text, new RegExp(`uptime_kuma_notification_outbox\\{status="${status}"\\} 0`))
  }
  assert.match(text, /uptime_kuma_notification_outbox_oldest_unfinished_seconds 0/)
  assert.match(text, /uptime_kuma_notification_outbox_oldest_due_seconds 0/)
  assert.match(text, /uptime_kuma_monitors\{status="up"\} 0/)
})

test('metrics format retained rows and oldest age', async () => {
  const text = await exportMetrics(undefined, fakeDb([], [
    { status: 'pending', count: 4 }, { status: 'dead', count: 2 },
  ], 137, 42))
  assert.match(text, /uptime_kuma_notification_outbox\{status="pending"\} 4/)
  assert.match(text, /uptime_kuma_notification_outbox\{status="dead"\} 2/)
  assert.match(text, /uptime_kuma_notification_outbox\{status="delivered"\} 0/)
  assert.match(text, /uptime_kuma_notification_outbox_oldest_unfinished_seconds 137/)
  assert.match(text, /uptime_kuma_notification_outbox_oldest_due_seconds 42/)
})

test('scoped metrics bind workspace and environment in all three queries', async () => {
  const db = fakeDb([], [], 12, 5)
  await exportMetrics({ workspaceId: 3, environmentId: 7 }, db)
  assert.equal(db.calls.length, 3)
  assert.ok(db.calls.every(text => text.includes('workspace_id') && text.includes('environment_id')))
  assert.ok(db.calls[2].includes('next_attempt_at') && db.calls[2].includes('lease_until') && db.calls[2].includes('statement_timestamp()'))
})
