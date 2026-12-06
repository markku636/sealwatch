import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SCHEDULED_MONITOR_TYPES } from '../shared/monitor-types'
import { chartQueueQuery, chartScheduledTypes } from './helpers/helm-autoscaling'

// P2：KEDA 的佇列查詢寫在 chart 裡，不能和程式碼的型別清單、認領條件漂移。
test('chart 的排程型別清單等於 SCHEDULED_MONITOR_TYPES', () => {
  assert.deepEqual([...chartScheduledTypes()].sort(), [...SCHEDULED_MONITOR_TYPES].sort())
})

test('chart 的佇列查詢條件與 worker 認領 SQL 一致', () => {
  const query = chartQueueQuery()
  const leases = readFileSync(new URL('../server/services/monitor/leases.ts', import.meta.url), 'utf8')
  for (const condition of ['next_check_at<=statement_timestamp()', '(lease_until IS NULL OR lease_until<=statement_timestamp())']) {
    assert.ok(leases.includes(condition), `leases.ts still uses ${condition}`)
    assert.ok(query.replace(/ <= /g, '<=').includes(condition), `chart query uses ${condition}`)
  }
  assert.match(query, /WHERE active AND type IN \(/)
  assert.doesNotMatch(query, /'push'/)
})

test('values 預設關閉自動擴縮', () => {
  const values = readFileSync(new URL('../deploy/helm/uptime-api/values.yaml', import.meta.url), 'utf8')
  assert.match(values, /autoscaling:\n  worker:\n    enabled: false/)
  assert.match(values, /  api:\n    enabled: false/)
})

test('db budget template uses the same pool defaults and roles as the server code', () => {
  const template = readFileSync(new URL('../deploy/helm/uptime-api/templates/db-budget.yaml', import.meta.url), 'utf8')
  const prismaSource = readFileSync(new URL('../server/utils/prisma.ts', import.meta.url), 'utf8')
  const workerSource = readFileSync(new URL('../server/utils/worker-prisma.ts', import.meta.url), 'utf8')
  const runtimeSource = readFileSync(new URL('../server/services/monitor/runtime.ts', import.meta.url), 'utf8')
  const values = readFileSync(new URL('../deploy/helm/uptime-api/values.yaml', import.meta.url), 'utf8')
  // API pool 預設與 server/utils/prisma.ts 一致
  const apiDefault = /DB_POOL_SIZE\|\|url\.searchParams\.get\('connection_limit'\)\|\|(\d+)/.exec(prismaSource)?.[1]
  assert.equal(/\.Values\.config\.DB_POOL_SIZE \| default (\d+)/.exec(template)?.[1], apiDefault)
  // worker pool 預設與 worker-prisma.ts 一致
  const workerDefault = /positiveSetting\('WORKER_DB_POOL_SIZE',(\d+)/.exec(workerSource)?.[1]
  assert.equal(/\.Values\.config\.WORKER_DB_POOL_SIZE \| default (\d+)/.exec(template)?.[1], workerDefault)
  // state-bridge（LISTEN 連線）只在非 worker 角色：api 每 pod +1，worker 不加
  assert.match(runtimeSource, /if\(options\.role!=='worker'\)\{bridge=new StateBridge\(\)/)
  assert.match(template, /\$apiConns := mul \$apiReplicas \(add \$pool 1\)/)
  assert.match(template, /\$workerConns := mul \$workerReplicas \(add \$pool \$workerPool\)/)
  assert.match(values, /^database:\n  maxConnections: 200\n/m)
})
