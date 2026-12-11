import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadSecurityHistoryMonitors, securityHalfDisabled } from '../utils/security-history-monitors'

function pagedFetcher(byType: Record<string, any[]>, pageSize = 2) {
  const calls: any[] = []
  const fetchPage = async (query: { type: string; limit: number; cursor?: string }) => {
    calls.push(query)
    const rows = byType[query.type] || []
    const start = query.cursor ? Number(query.cursor) : 0
    const slice = rows.slice(start, start + pageSize)
    const next = start + pageSize < rows.length ? String(start + pageSize) : null
    return { data: slice, page: { nextCursor: next } }
  }
  return { fetchPage, calls }
}

const wsa = (id: number, extra: Record<string, unknown> = {}) => ({ id, name: `WSA ${id}`, type: 'website-security-audit', active: true, interval: 3600, ...extra })

test('history monitors follow nextCursor across pages and query by type', async () => {
  const { fetchPage, calls } = pagedFetcher({ 'website-security-audit': [wsa(3), wsa(150), wsa(151), wsa(400), wsa(999)] })
  const rows = await loadSecurityHistoryMonitors({ fetchPage })
  assert.deepEqual(rows.map(row => row.id), [3, 150, 151, 400, 999])
  assert.ok(calls.every(call => call.limit === 200))
  assert.deepEqual([...new Set(calls.map(call => call.type))].sort(), ['security-scan', 'website-security-audit'])
  assert.equal(calls.filter(call => call.type === 'website-security-audit').length, 3, 'three pages for five rows at page size 2')
})

test('legacy security-scan monitors are merged, de-duplicated and sorted by id', async () => {
  const { fetchPage } = pagedFetcher({
    'website-security-audit': [wsa(20)],
    'security-scan': [{ id: 5, name: 'Old', type: 'security-scan', active: 0, interval: 0 }, { id: 20, name: 'dup', type: 'security-scan' }],
  })
  const rows = await loadSecurityHistoryMonitors({ fetchPage })
  assert.deepEqual(rows, [
    { id: 5, name: 'Old', active: false, interval: 86400 },
    { id: 20, name: 'WSA 20', active: true, interval: 3600 },
  ])
})

test('editors exclude WSA monitors whose security half is disabled; unknown bodies are kept', async () => {
  const { fetchPage } = pagedFetcher({ 'website-security-audit': [wsa(1), wsa(2), wsa(3), wsa(4)] })
  const bodies: Record<number, string | undefined> = {
    1: JSON.stringify({ url: 'https://a.example', security: { enabled: false } }),
    2: JSON.stringify({ url: 'https://b.example', security: { enabled: true } }),
    3: undefined,
  }
  const rows = await loadSecurityHistoryMonitors({
    fetchPage,
    fetchBody: async id => { if (id === 4) throw new Error('boom'); return bodies[id] },
  })
  assert.deepEqual(rows.map(row => row.id), [2, 3, 4])
})

test('a cursor that never advances does not loop forever', async () => {
  let calls = 0
  const rows = await loadSecurityHistoryMonitors({
    fetchPage: async query => { calls++; return query.type === 'website-security-audit' ? { data: [wsa(1)], page: { nextCursor: 'same' } } : { data: [] } },
  })
  assert.deepEqual(rows.map(row => row.id), [1])
  assert.ok(calls <= 4, `stopped early (calls=${calls})`)
})

test('securityHalfDisabled only treats an explicit enabled:false as disabled', () => {
  assert.equal(securityHalfDisabled(undefined), false)
  assert.equal(securityHalfDisabled(''), false)
  assert.equal(securityHalfDisabled('{oops'), false)
  assert.equal(securityHalfDisabled('{}'), false)
  assert.equal(securityHalfDisabled({ security: { enabled: false } }), true)
  assert.equal(securityHalfDisabled(JSON.stringify({ audit: { enabled: false } })), false)
})
