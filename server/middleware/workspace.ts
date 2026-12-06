import { requireWorkspace } from '../utils/workspace'

export default defineEventHandler(async event => {
  const path = getRequestURL(event).pathname
  // MCP uses POST for JSON-RPC but every tool is read-only and resolves scope itself;
  // requiring editor here would wrongly reject read-scoped API keys.
  if (!path.startsWith('/api/v1/') || ['/api/v1/health', '/api/v1/workspaces', '/api/v1/mcp'].includes(path)) return
  if (event.method === 'GET' && /^\/api\/v1\/status-pages?\/[^/]+(?:\/(monitors|heartbeat|incidents|incidents\/history|config|maintenances))?$/.test(path)) return
  if (event.method === 'POST' && /^\/api\/v1\/status-pages\/[^/]+\/unlock$/.test(path)) return
  if (/^\/api\/v1\/(nodes|settings|users)(?:\/|$)/.test(path)) return
  await requireWorkspace(event, ['GET', 'HEAD', 'OPTIONS'].includes(event.method) ? 'viewer' : 'editor')
})
