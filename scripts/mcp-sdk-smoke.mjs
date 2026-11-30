// 官方 MCP SDK 煙測：用既有 API key 連上 Streamable HTTP endpoint，驗證 tools/list 與幾個工具呼叫。
// 用法：SEALWATCH_API_KEY=uk_... node scripts/mcp-sdk-smoke.mjs
// 可用 SEALWATCH_MCP_URL 指向其他環境（預設 https://uptime.markkulab.net/api/v1/mcp）。
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const key = process.env.SEALWATCH_API_KEY
if (!key) throw Error('SEALWATCH_API_KEY required')
const url = new URL(process.env.SEALWATCH_MCP_URL || 'https://uptime.markkulab.net/api/v1/mcp')
const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers: { 'x-api-key': key } } })
const client = new Client({ name: 'sealwatch-sdk-smoke', version: '1.0.0' })

try {
  await client.connect(transport)
  const listed = await client.listTools()
  const names = listed.tools.map(tool => tool.name)
  const expected = ['search_monitors', 'monitor_overview', 'search', 'recent_events', 'list_incidents', 'delivery_log']
  for (const name of expected) if (!names.includes(name)) throw Error(`missing tool: ${name}`)
  if (listed.tools.some(tool => tool.annotations?.destructiveHint === true)) throw Error('destructive tool exposed')

  const calls = []
  for (const [name, args] of [
    ['monitor_overview', {}],
    ['search_monitors', { query: 'demo', limit: 2 }],
    ['recent_events', { limit: 2 }],
    ['search', { query: 'demo', kinds: ['status_pages'], limitPerKind: 2 }],
  ]) {
    const result = await client.callTool({ name, arguments: args })
    if (result.isError) throw Error(`${name} returned isError: ${JSON.stringify(result.content)}`)
    calls.push(name)
  }
  console.info(JSON.stringify({ ok: true, tools: names.length, calls }))
} finally {
  await client.close()
}
