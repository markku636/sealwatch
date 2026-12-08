import assert from 'node:assert/strict'
import { test } from 'node:test'
import { commitMonitorResult } from '../server/services/monitor/commit-result'
import { formatMessage, sendNotification, notificationProviders } from '../server/services/notification/sender'

function makeTx() {
  const outbox: any[] = [], dedupe = new Set<string>()
  const now = new Date('2026-12-08T01:00:00.000Z')
  const tx: any = {
    $queryRaw: async () => [{ now }],
    heartbeat: { create: async ({ data }: any) => ({ id: 1, ...data }) },
    monitorState: { findUnique: async () => ({ status: 1, ping: 900, statusChangedAt: now, checkedAt: now, revision: 0n }), upsert: async () => ({}) },
    notification: { findMany: async () => [{ id: 7 }] },
    notificationDedupe: { createManyAndReturn: async ({ data }: any) => data.filter((row: any) => !dedupe.has(row.key) && dedupe.add(row.key)).map((row: any) => ({ key: row.key })) },
    notificationOutbox: { createMany: async ({ data }: any) => { outbox.push(...data) } },
  }
  return { tx, outbox }
}
const monitor: any = { id: 51, workspaceId: 1, environmentId: 1, name: 'Checkout flow', runId: '00000000-0000-4000-8000-000000000051', scheduledFor: new Date(), configVersion: 1, interval: 3600, expiryNotification: false }

// D13：流程靠備援 selector 才通過 → 仍是 UP，但每個通道每天提醒一次；一般通過不提醒
test('flow fallback: one reminder per channel per day, plain passes stay quiet', async () => {
  const { tx, outbox } = makeTx()
  const healed = { status: 1, ping: 900, code: 'FLOW_FALLBACK_USED', msg: 'Flow passed (3 steps); fallback selector used on step 2 (#1) at https://shop.example.com/cart?token=abc' }
  await commitMonitorResult(tx, monitor, healed as any)
  await commitMonitorResult(tx, monitor, healed as any)
  assert.equal(outbox.length, 1, 'deduplicated within the day')
  assert.equal(outbox[0].eventType, 'flow-fallback')
  assert.equal(outbox[0].payload.code, 'FLOW_FALLBACK_USED')
  assert.match(outbox[0].payload.detail, /step 2 \(#1\)/)
  assert.ok(!outbox[0].payload.detail.includes('token=abc'), 'query strings are stripped from the detail')
  await commitMonitorResult(tx, monitor, { status: 1, ping: 900, code: 'FLOW_OK', msg: 'Flow passed (3 steps)' } as any)
  assert.equal(outbox.length, 1)
})

test('flow fallback: notification wording', async () => {
  let sent: any
  (notificationProviders as any).capture = { send: async (_config: any, message: any) => { sent = message } }
  await sendNotification({ type: 'capture', config: {} }, { id: 51, name: 'Checkout flow' }, { status: 1, ping: 900, code: 'FLOW_FALLBACK_USED', msg: 'Flow passed (3 steps); fallback selector used on step 2 (#1)', eventType: 'flow-fallback' } as any)
  assert.equal(sent.title, '🩹 Checkout flow passed using a fallback selector')
  assert.match(sent.body, /step 2 \(#1\)\. Update the step's selector/)
  assert.equal(formatMessage({ name: 'x' }, { status: 1, ping: 1, code: 'FLOW_OK' } as any).title, '🟢 x is UP')
})
