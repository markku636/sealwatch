import assert from 'node:assert/strict'
import { test } from 'node:test'
import { commitMonitorResult } from '../server/services/monitor/commit-result'
import { heartbeatSummary, withTraceUrl } from '../server/utils/serialize'

function makeTx() {
  const beats: any[] = [], states: any[] = []
  const tx: any = {
    $queryRaw: async () => [{ now: new Date('2026-12-07T02:00:00Z') }],
    heartbeat: { create: async ({ data }: any) => { beats.push(data); return { id: 9n, ...data } } },
    monitorState: {
      findUnique: async () => ({ status: 1, ping: 10, statusChangedAt: new Date('2026-12-07T01:00:00Z'), checkedAt: new Date('2026-12-07T01:59:00Z'), revision: 3n }),
      upsert: async (args: any) => { states.push(args); return {} },
    },
    notification: { findMany: async () => [] },
    setting: { findUnique: async () => null },
    notificationOutbox: { deleteMany: async () => ({}), createMany: async () => ({}) },
  }
  return { tx, beats, states }
}
const monitor: any = { id: 5, workspaceId: 1, environmentId: 1, name: 'api', runId: '00000000-0000-4000-8000-000000000009', scheduledFor: new Date(), configVersion: 1, interval: 60 }

test('心跳存下 trace id 與時間分段；monitor_states 也記最新 trace id', async () => {
  const { tx, beats, states } = makeTx()
  const traceId = 'ab'.repeat(16)
  await commitMonitorResult(tx, monitor, { status: 1, ping: 120, msg: 'ok', code: 'CHECK_OK', traceId, timing: { dns: 3.4, connect: 12, tls: null, ttfb: 80, download: 4 } })
  assert.equal(beats[0].traceId, traceId)
  assert.deepEqual(beats[0].timing, { dns: 3, connect: 12, tls: null, ttfb: 80, download: 4 })
  assert.equal(states[0].update.traceId, traceId)
  assert.equal(states[0].create.traceId, traceId)
})

test('格式不對的 trace id／時間分段不存', async () => {
  const { tx, beats } = makeTx()
  await commitMonitorResult(tx, monitor, { status: 0, ping: 5, msg: 'x', code: 'TIMEOUT', traceId: 'not-a-trace', timing: { dns: -1, connect: 1, tls: 1, ttfb: 1, download: 1 } as any })
  assert.equal(beats[0].traceId, null)
  assert.equal(beats[0].timing?.dns, undefined, 'invalid timing becomes DbNull')
})

test('序列化：只有存在時才帶 traceId／timing；有範本才補 traceUrl', () => {
  const base = { id: 1n, monitorId: 5, status: 1, time: new Date(), ping: 1, important: false, duration: 0, checkCode: 'CHECK_OK', assertionResults: null }
  assert.equal('traceId' in heartbeatSummary({ ...base, traceId: null, timing: null }), false)
  const summary = heartbeatSummary({ ...base, traceId: 'cd'.repeat(16), timing: { dns: 1 } })
  assert.deepEqual(summary.timing, { dns: 1 })
  assert.equal(withTraceUrl(summary, 'https://tempo.example/trace/{traceId}').traceUrl, `https://tempo.example/trace/${'cd'.repeat(16)}`)
  assert.equal('traceUrl' in withTraceUrl(summary, ''), false)
})
