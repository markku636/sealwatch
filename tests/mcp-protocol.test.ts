import { test } from 'node:test'
import assert from 'node:assert/strict'
import { z } from 'zod'
import { handleMcpBody, handleMcpMessage } from '../server/utils/mcp-protocol'

const ctx = {
  serverInfo: { name: 'sealwatch-test', version: '1.0.0' },
  tools: [
    {
      name: 'echo', description: 'echo text', schema: z.object({ text: z.string().max(20).default('hi') }),
      annotations: { readOnlyHint: true }, run: async ({ text }: { text: string }) => ({ text }),
    },
    {
      name: 'boom', description: 'fails', schema: z.object({}),
      run: async () => { const error: any = new Error('database password'); error.statusCode = 500; throw error },
    },
  ],
}
const call = async (message: unknown) => {
  const response = await handleMcpMessage(message, ctx)
  return response && { ...response, result: response.result as any }
}

test('initialize negotiates a supported protocol version and advertises tools', async () => {
  const response = await call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })
  assert.equal(response?.result.protocolVersion, '2025-03-26')
  assert.equal(response?.result.capabilities.tools.listChanged, false)
  assert.deepEqual(response?.result.serverInfo, { name: 'sealwatch-test', version: '1.0.0' })
  const fallback = await call({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: 'nope' } })
  assert.equal(fallback?.result.protocolVersion, '2025-06-18')
})

test('tools/list emits JSON Schema without making defaulted arguments mandatory', async () => {
  const response = await call({ jsonrpc: '2.0', id: 3, method: 'tools/list' })
  const tools = response?.result.tools as any[]
  assert.deepEqual(tools.map(t => t.name), ['echo', 'boom'])
  assert.equal(tools[0].inputSchema.properties.text.default, 'hi')
  assert.equal(tools[0].inputSchema.required, undefined)
  assert.equal(tools[0].annotations.readOnlyHint, true)
})

test('tools/call validates arguments, returns text content and masks internal errors', async () => {
  const success = await call({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'echo', arguments: { text: 'ok' } } })
  assert.deepEqual(success?.result, { content: [{ type: 'text', text: '{"text":"ok"}' }], isError: false })
  const defaults = await call({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'echo' } })
  assert.deepEqual(defaults?.result, { content: [{ type: 'text', text: '{"text":"hi"}' }], isError: false })
  const invalid = await call({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'echo', arguments: { text: 123 } } })
  assert.equal(invalid?.error?.code, -32602)
  const unknown = await call({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'nope' } })
  assert.equal(unknown?.error?.code, -32602)
  const failed = await call({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'boom' } })
  assert.equal(failed?.result.isError, true)
  assert.ok(!JSON.stringify(failed).includes('database password'))
})

test('notifications stay silent, unknown methods and invalid requests use JSON-RPC errors', async () => {
  assert.equal(await call({ jsonrpc: '2.0', method: 'notifications/initialized' }), null)
  assert.equal(await call({ jsonrpc: '2.0', id: null, method: 'notifications/cancelled' }), null)
  assert.equal((await call({ jsonrpc: '2.0', id: 9, method: 'unknown' }))?.error?.code, -32601)
  assert.equal((await call({ hello: 'world' }))?.error?.code, -32600)
  assert.deepEqual(await call({ jsonrpc: '2.0', id: 10, method: 'ping' }), { jsonrpc: '2.0', id: 10, result: {} })
})

test('initialize without params and empty auxiliary capabilities stay valid', async () => {
  const init = await call({ jsonrpc: '2.0', id: 11, method: 'initialize' })
  assert.equal(init?.result.protocolVersion, '2025-06-18')
  for (const method of ['resources/list', 'prompts/list']) {
    const response = await call({ jsonrpc: '2.0', id: 12, method })
    assert.deepEqual(response?.result, { [method.split('/')[0]]: [] })
  }
  assert.equal(await call({ jsonrpc: '2.0', method: 'logging/setLevel', params: { level: 'info' } }), null)
})

test('oversized and malformed tool arguments are rejected before handlers run', async () => {
  const tooLong = await call({ jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'echo', arguments: { text: 'x'.repeat(21) } } })
  assert.equal(tooLong?.error?.code, -32602)
  const notObject = await call({ jsonrpc: '2.0', id: 14, method: 'tools/call', params: { name: 'echo', arguments: 'text' } })
  assert.equal(notObject?.error?.code, -32602)
  const nullArgs = await call({ jsonrpc: '2.0', id: 15, method: 'tools/call', params: { name: 'echo', arguments: null } })
  assert.equal(nullArgs?.result.isError, false)
})

test('batch size is bounded and empty batches are rejected', async () => {
  const empty = await handleMcpBody([], ctx)
  assert.equal((empty as any).error?.code, -32600)
  const tooMany = await handleMcpBody(Array.from({ length: 21 }, (_, index) => ({ jsonrpc: '2.0', id: index, method: 'ping' })), ctx)
  assert.equal((tooMany as any).error?.code, -32600)
})

test('batch handling keeps response order and drops notification responses', async () => {
  const response = await handleMcpBody([
    { jsonrpc: '2.0', id: 'a', method: 'ping' },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 'b', method: 'tools/call', params: { name: 'echo', arguments: { text: 'batch' } } },
  ], ctx)
  assert.deepEqual((response as any[]).map(item => item.id), ['a', 'b'])
  assert.equal(await handleMcpBody({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx), null)
})
