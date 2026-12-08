import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recentAveragePing, pingSparkline } from '../utils/ping-summary'

test('recent average ping ignores failed rows and out-of-range values', () => {
  assert.equal(recentAveragePing([{ ping: 100 }, { ping: 200 }, { ping: null }]), 150)
  assert.equal(recentAveragePing([{ ping: -1 }, { ping: 400000 }]), null)
  assert.equal(recentAveragePing(null), null)
  assert.equal(recentAveragePing([{ ping: 100, status: 1 }, { ping: 30000, status: 0 }, { ping: 200, status: 1 }]), 150, 'DOWN checks (often timeouts) are left out')
  assert.equal(recentAveragePing([{ ping: 90, status: 1, checkCode: 'AUDIT_OK' }, { ping: 40, status: 0, checkCode: 'AUDIT_LOW' }]), 65, 'audit scores keep the failing (low) ones')
})

test('recent average ping uses only the latest bounded window', () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ ping: i + 1 }))
  assert.equal(recentAveragePing(rows, 10), 16)
})

test('ping sparkline: scales recent UP pings into a small polyline', () => {
  assert.equal(pingSparkline([{ping: 10, status: 1}, {ping: 20, status: 1}]), null, 'needs 3 points')
  const line = pingSparkline([{ping: 100, status: 1}, {ping: 9999, status: 0}, {ping: 200, status: 1}, {ping: 150, status: 1}], 60, 16)!
  assert.deepEqual([line.min, line.max, line.count], [100, 200, 3], 'DOWN beats are skipped')
  assert.equal(line.points, '0,14.5 30,1.5 60,8')
  assert.equal(pingSparkline([{ping: 5}, {ping: 5}, {ping: 5}], 20, 10)!.points, '0,5 10,5 20,5', 'flat line in the middle')
  assert.equal(pingSparkline(null), null)
})
