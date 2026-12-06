import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportMetrics } from '../server/utils/metrics-exporter'

function fakeDb(rows: any[], outbox: any[], seconds = 0, dueSeconds = 0, queue: any = { due: 0, oldestDue: 0n, leased: 0 }) {
  const calls: any[] = []
  return {
    calls,
    $queryRaw: async (sql: any) => {
      const text = String(sql?.strings?.join('') || sql || '')
      calls.push(text)
      if (text.includes('notification_outbox') && text.includes('GROUP BY status')) return outbox
      if (text.includes('notification_outbox')) return [{ seconds: BigInt(seconds), dueSeconds: BigInt(dueSeconds) }]
      if (text.includes('next_check_at')) return [queue]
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
  assert.equal(db.calls.length, 4)
  assert.ok(db.calls.every(text => text.includes('workspace_id') && text.includes('environment_id')))
  assert.ok(db.calls[2].includes('next_attempt_at') && db.calls[2].includes('lease_until') && db.calls[2].includes('statement_timestamp()'))
})

test('P1：排程佇列深度給 KEDA／HPA（到期未租、最久等待、執行中）', async () => {
  const empty = await exportMetrics(undefined, fakeDb([], []))
  assert.match(empty, /^sealwatch_due_now 0$/m)
  assert.match(empty, /^sealwatch_oldest_due_seconds 0$/m)
  assert.match(empty, /^sealwatch_inflight 0$/m)
  assert.match(empty, /# TYPE sealwatch_due_now gauge/)
  const db = fakeDb([], [], 0, 0, { due: 37, oldestDue: 12n, leased: 5 })
  const text = await exportMetrics(undefined, db)
  assert.match(text, /^sealwatch_due_now 37$/m)
  assert.match(text, /^sealwatch_oldest_due_seconds 12$/m)
  assert.match(text, /^sealwatch_inflight 5$/m)
  const queueSql = db.calls[3]
  assert.ok(queueSql.includes('active') && queueSql.includes('type IN') && queueSql.includes('lease_until'), '條件與 worker 認領 SQL 一致')
})
