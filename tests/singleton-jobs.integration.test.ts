import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {PrismaClient} from '@prisma/client'
import {cleanupRuntime} from '../server/services/monitor/cleanup'
import {rollupBatch} from '../server/services/uptime/rollup'
import {retainHistory} from '../server/services/uptime/retention'

// P1.2（Auto Scaling 前置）：多個 replica 同時跑背景單例工作時，advisory lock 只讓一個真的執行。
// 3 個獨立的 PrismaClient 各自有自己的連線池，模擬 3 個 pod。
const replicas = () => [new PrismaClient(), new PrismaClient(), new PrismaClient()]
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

test('only one of three replicas acquires each singleton job lock', {timeout:60000}, async () => {
  const clients = replicas()
  try {
    for (const key of [4, 5]) {
      const attempt = () => Promise.all(clients.map(db => db.$transaction(async (tx: any) => {
        const [row] = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(1420261114, ${key}::int) AS acquired`
        if (row.acquired) await tx.$queryRaw`SELECT pg_sleep(0.4)::text AS slept`
        return row.acquired as boolean
      }, {timeout:10000})))
      // 測試伺服器自己的背景工作偶爾也會拿這把鎖：那一輪三個都拿不到，等一下再試
      let results = await attempt()
      for (let retry = 0; retry < 5 && !results.some(Boolean); retry++) { await pause(500); results = await attempt() }
      assert.equal(results.filter(Boolean).length, 1, `exactly one replica holds job lock ${key}`)
      // 交易結束就釋放：下一輪任何 replica 都能再取得
      const [again] = await clients[1]!.$queryRaw<any[]>`SELECT pg_try_advisory_lock(1420261114, ${key}::int) AS acquired`
      assert.equal(again.acquired, true)
      await clients[1]!.$queryRaw`SELECT pg_advisory_unlock(1420261114, ${key}::int)`
    }
  } finally { await Promise.all(clients.map(db => db.$disconnect())) }
})

test('runtime cleanup, rollup and retention skip while another replica holds the lock', {timeout:60000}, async () => {
  const [holder, second, third] = replicas()
  const stale = randomUUID()
  try {
    await second!.workerInstance.create({data:{instanceId:stale, role:'worker', concurrency:1, metrics:{}, lastSeen:new Date(Date.now() - 8 * 86_400_000)}})
    let release!: () => void
    const released = new Promise<void>(resolve => { release = resolve })
    let ready!: () => void
    const acquired = new Promise<void>(resolve => { ready = resolve })
    const holding = holder!.$transaction(async (tx: any) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(1420261114, 4)::text AS a, pg_advisory_xact_lock(1420261114, 5)::text AS b`
      ready()
      await released
    }, {timeout:20000})
    await acquired

    // 另一個 replica 的清理：拿不到鎖就直接返回，過期的 worker 紀錄還在
    await cleanupRuntime(second)
    assert.ok(await second!.workerInstance.findUnique({where:{instanceId:stale}}), 'cleanup skipped while locked')
    assert.deepEqual(await rollupBatch(third), {monitors:0, buckets:0})
    assert.deepEqual(await retainHistory(third, {enabled:true}), {rawDeleted:0, hourlyDeleted:0, enabled:true})

    release(); await holding
    await pause(50)
    await cleanupRuntime(second)
    assert.equal(await second!.workerInstance.findUnique({where:{instanceId:stale}}), null, 'cleanup runs once the lock is free')
  } finally {
    await second!.workerInstance.deleteMany({where:{instanceId:stale}}).catch(() => {})
    await Promise.all([holder, second, third].map(db => db!.$disconnect()))
  }
})
