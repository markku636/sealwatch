import { requireRequestSession } from '../../utils/request-session'
import { handleMcpBody } from '../../utils/mcp-protocol'
import { buildMcpTools } from '../../utils/mcp-tools'

/** Streamable HTTP (JSON responses) MCP endpoint; API keys and sessions use the existing /api/v1 auth path. */
export default defineEventHandler(async (event) => {
  const session = await requireRequestSession(event)
  if (!(getHeader(event, 'content-type') || '').toLowerCase().includes('application/json')) {
    throw createError({ statusCode: 415, message: 'application/json required' })
  }
  const response = await handleMcpBody(await readBody(event), {
    tools: buildMcpTools(session, session.user.platformAdmin === true && event.context.authMethod === 'session'),
    serverInfo: { name: 'sealwatch', version: '1.0.0' },
  })
  if (response === null) {
    setResponseStatus(event, 202)
    return null
  }
  setResponseHeader(event, 'Content-Type', 'application/json; charset=utf-8')
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return response
})
