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
