/** Stateless Streamable HTTP JSON-RPC framing for tools-only MCP servers. */
import { z } from 'zod'

export const MCP_PROTOCOL_VERSION = '2025-06-18'
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

export interface McpTool<Args = any> {
  name: string
  description: string
  schema: z.ZodType<Args>
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean }
  run: (args: Args) => Promise<unknown>
}

export interface McpServerContext {
  tools: McpTool<any>[]
  serverInfo: { name: string; version: string }
}

export interface RpcResponse {
  jsonrpc: '2.0'
  id: string | number | null
  result?: unknown
  error?: { code: number; message: string }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const failure = (id: string | number | null, code: number, message: string): RpcResponse => ({ jsonrpc: '2.0', id, error: { code, message } })
const ok = (id: string | number | null, result: unknown): RpcResponse => ({ jsonrpc: '2.0', id, result })

function toolSchema(tool: McpTool<any>) {
  const schema = z.toJSONSchema(tool.schema) as Record<string, any>
  delete schema.$schema
  if (Array.isArray(schema.required)) {
    const properties = schema.properties ?? {}
    schema.required = schema.required.filter((key: string) => properties[key]?.default === undefined)
    if (!schema.required.length) delete schema.required
  }
  return schema
}

/** Returns null for notifications (no JSON-RPC response is allowed for them). */
export async function handleMcpMessage(message: unknown, ctx: McpServerContext): Promise<RpcResponse | null> {
  if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return failure(null, -32600, 'Invalid Request')
  }
  const id = typeof message.id === 'string' || (typeof message.id === 'number' && Number.isFinite(message.id)) ? message.id : null
  const notification = !Object.prototype.hasOwnProperty.call(message, 'id') || message.id === null
  const method = message.method
  const params = message.params

  if (method.startsWith('notifications/')) return null
  if (notification) {
    // Only known notifications are acknowledged; every other id-less call is an invalid request.
    return method === 'initialize' ? failure(null, -32600, 'Invalid Request') : null
  }
  if (method === 'initialize') {
    const requested = isObject(params) && typeof params.protocolVersion === 'string' ? params.protocolVersion : undefined
    return ok(id, {
      protocolVersion: requested && SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : MCP_PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: ctx.serverInfo,
      instructions: 'SealWatch 唯讀尋檢工具。所有工具沿用呼叫者的 workspace/environment 與角色，不回傳監控憑證或通知 payload。',
    })
  }
  if (method === 'ping') return ok(id, {})
  if (method === 'tools/list') return ok(id, { tools: ctx.tools.map(tool => ({
    name: tool.name, description: tool.description, inputSchema: toolSchema(tool),
    ...(tool.annotations ? { annotations: tool.annotations } : {}),
  })) })
  if (method === 'resources/list' || method === 'prompts/list') return ok(id, { [method.split('/')[0]]: [] })
  if (method === 'tools/call') {
    if (!isObject(params) || typeof params.name !== 'string') return failure(id, -32602, 'Invalid params')
    const tool = ctx.tools.find(entry => entry.name === params.name)
    if (!tool) return failure(id, -32602, `Unknown tool: ${params.name}`)
    const parsed = tool.schema.safeParse(params.arguments ?? {})
    if (!parsed.success) return failure(id, -32602, 'Invalid tool arguments')
    try {
      const result = await tool.run(parsed.data)
      return ok(id, { content: [{ type: 'text', text: JSON.stringify(result) }], isError: false })
    } catch (error: any) {
      const status = typeof error?.statusCode === 'number' ? error.statusCode : 500
      const message = status >= 500 ? 'Internal tool error' : (typeof error?.message === 'string' ? error.message : 'Tool error')
      return ok(id, { content: [{ type: 'text', text: message }], isError: true })
    }
  }
  return failure(id, -32601, 'Method not found')
}

export async function handleMcpBody(body: unknown, ctx: McpServerContext): Promise<RpcResponse | RpcResponse[] | null> {
  // JSON-RPC batching is kept small and bounded; clients normally send a single object.
  if (Array.isArray(body)) {
    if (body.length > 20 || body.length === 0) return failure(null, -32600, 'Invalid Request')
    const responses = await Promise.all(body.map(message => handleMcpMessage(message, ctx)))
    const visible = responses.filter((response): response is RpcResponse => response !== null)
    return visible.length ? visible : null
  }
  return handleMcpMessage(body, ctx)
}
