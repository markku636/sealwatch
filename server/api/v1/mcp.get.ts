/** Stateless server: server-initiated SSE is not used; clients should POST JSON-RPC messages. */
export default defineEventHandler((event) => {
  setResponseHeader(event, 'Allow', 'POST')
  setResponseHeader(event, 'Cache-Control', 'no-store')
  throw createError({ statusCode: 405, statusMessage: 'Method Not Allowed', message: 'Use POST for MCP JSON-RPC messages' })
})
