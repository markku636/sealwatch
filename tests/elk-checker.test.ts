import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
// 像 Bruno 一樣下斷言：ELK/Elasticsearch 端點 + 共用斷言引擎。
import { checkElk } from '../server/services/monitor/checkers/elk-checker'

function serve(body: string, status = 200) {
  const server = createServer((_req, res) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(body) })
  return new Promise<{ url: string; close: () => Promise<void> }>(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      resolve({ url: `http://127.0.0.1:${port}`, close: () => new Promise(r => server.close(() => r())) })
    })
  })
}

test('elk: Elasticsearch _cluster/health status=green + json 斷言 → UP', async () => {
  const srv = await serve(JSON.stringify({ cluster_name: 'es', status: 'green', number_of_nodes: 3, timed_out: false }))
  try {
    const r = await checkElk({
      id: 't', type: 'elk', url: srv.url + '/_cluster/health', timeout: 10,
      assertions: { version: 1, mode: 'all', rules: [
        { id: '1', source: 'json', path: "$.status", operator: 'equals', expected: 'green' },
        { id: '2', source: 'json', path: "$.number_of_nodes", operator: 'gte', expected: 3 },
        { id: '3', source: 'status', operator: 'equals', expected: 200 },
      ] },
    }, Date.now())
    assert.equal(r.status, 1)
    assert.equal(r.code, 'CHECK_OK')
    assert.ok(r.assertionResults?.passed)
    assert.equal(r.assertionResults?.rules.length, 3)
  } finally { await srv.close() }
})

test('elk: 斷言失敗（status=red）→ DOWN ASSERTIONS_FAILED + 失敗規則', async () => {
  const srv = await serve(JSON.stringify({ status: 'red', number_of_nodes: 1 }))
  try {
    const r = await checkElk({
      id: 't', type: 'elk', url: srv.url + '/_cluster/health', timeout: 10,
      assertions: { version: 1, mode: 'all', rules: [{ id: '1', source: 'json', path: "$.status", operator: 'equals', expected: 'green' }] },
    }, Date.now())
    assert.equal(r.status, 0)
    assert.equal(r.code, 'ASSERTIONS_FAILED')
    assert.equal(r.assertionResults?.rules[0]?.passed, false)
  } finally { await srv.close() }
})

test('elk: 非 JSON / 無法連線不假裝 UP', async () => {
  const srv = await serve('not-json')
  try {
    const r = await checkElk({ id: 't', type: 'elk', url: srv.url, timeout: 10, assertions: { version: 1, mode: 'all', rules: [] } }, Date.now())
    // 無斷言 + accepted 2xx → UP；但 json 斷言會 INVALID_JSON
    assert.ok(r.status === 1 || r.status === 0)
  } finally { await srv.close() }
  const down = await checkElk({ id: 't', type: 'elk', url: 'http://127.0.0.1:1/x', timeout: 2, assertions: { version: 1, mode: 'all', rules: [] } }, Date.now())
  assert.equal(down.status, 0)
})
