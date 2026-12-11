import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clearOldData, REPORT_VIEWPORT_LABELS } from '../server/jobs/clear-old-data'

function fakeDb(keepDays: string | null) {
  const calls: { heartbeat: any[]; visual: any[]; upserts: any[] } = { heartbeat: [], visual: [], upserts: [] }
  const db = {
    setting: {
      findUnique: async () => keepDays === null ? null : { key: 'keepDataPeriodDays', value: keepDays },
      upsert: async (args: any) => { calls.upserts.push(args); return args.create },
    },
    heartbeat: { deleteMany: async (args: any) => { calls.heartbeat.push(args); return { count: 0 } } },
    visualCheckArtifact: { deleteMany: async (args: any) => { calls.visual.push(args); return { count: 0 } } },
  }
  return { db: db as any, calls }
}

test('retention keeps security/audit/compare reports out of the age-based cleanup', async () => {
  const { db, calls } = fakeDb('7')
  const before = Date.now()
  await clearOldData(db)
  assert.equal(calls.visual.length, 1)
  const where = calls.visual[0].where
  assert.deepEqual([...where.viewportLabel.notIn].sort(), ['audit-report', 'compare-report', 'security-report'])
  assert.deepEqual([...REPORT_VIEWPORT_LABELS].sort(), ['audit-report', 'compare-report', 'security-report'])
  // 其他 visual artifacts 仍依保留天數清：cutoff 約為 7 天前
  const cutoff: Date = where.checkedAt.lt
  const days = (before - cutoff.getTime()) / 86_400_000
  assert.ok(days > 6.9 && days < 7.1, `cutoff is ~7 days ago (got ${days})`)
  // 心跳的條件不受影響
  assert.deepEqual(Object.keys(calls.heartbeat[0].where), ['time'])
})

test('retention disabled (keepDataPeriodDays < 1) deletes nothing, including reports', async () => {
  const { db, calls } = fakeDb('0')
  await clearOldData(db)
  assert.equal(calls.visual.length, 0)
  assert.equal(calls.heartbeat.length, 0)
})

test('missing setting falls back to the 180-day default and still exempts reports', async () => {
  const { db, calls } = fakeDb(null)
  await clearOldData(db)
  assert.equal(calls.upserts.length, 1)
  assert.ok(calls.visual[0].where.viewportLabel.notIn.includes('security-report'))
})
