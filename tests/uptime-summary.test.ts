import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeUptimeDays } from '../utils/uptime-summary'

test('uptime summary buckets follow the heatmap colour thresholds', () => {
  const days = [
    {uptime:100}, {uptime:99.5}, {uptime:95}, {uptime:90}, {uptime:89}, {uptime:50}, {uptime:0}, {}, {uptime:undefined},
  ]
  const summary = summarizeUptimeDays(days, 90)
  assert.deepEqual(summary, {healthyDays:2, degradedDays:2, outageDays:3, unknownDays:83})
  assert.equal(summary.healthyDays + summary.degradedDays + summary.outageDays + summary.unknownDays, 90)
})

test('non-finite uptime counts as unknown', () => {
  assert.deepEqual(summarizeUptimeDays([{uptime:Number.NaN}, {uptime:99}], 5),
    {healthyDays:1, degradedDays:0, outageDays:0, unknownDays:4})
})
