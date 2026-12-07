import { requireRequestSession, requirePlatformAdmin } from '../utils/request-session'

export default defineEventHandler(async (event) => {
  const path = getRequestURL(event).pathname
  const method = event.method
  if (!path.startsWith('/api/')) return
  if (method === 'POST' && ['/api/auth/login', '/api/auth/setup'].includes(path)) return
  if (method === 'GET' && ['/api/health', '/api/v1/health', '/api/health/live', '/api/health/ready', '/api/entry-page'].includes(path)) return
  if (method === 'GET' && (/^\/api\/(status\/|badge\/|status-page\/)/.test(path)
    || /^\/api\/v1\/status-pages?\/[^/]+(?:\/(monitors|heartbeat|incidents|incidents\/history|config|maintenances))?$/.test(path))) return
  if (method === 'POST' && /^\/api\/v1\/status-pages\/[^/]+\/unlock$/.test(path)) return
  if (['GET', 'POST'].includes(method) && /^\/api\/push\/[^/]+$/.test(path)) return
  // C11：唯讀分享快照（token 本身就是授權）
  if (method === 'GET' && /^\/api\/public\/shares\/[^/]{1,64}$/.test(path)) return
  const session = await requireRequestSession(event)
  if (/^\/api\/(cluster(?:\/|$)|node-info$|cloudflared\/|settings\/)/.test(path)
    || /^\/api\/v1\/(users(?:\/|$)|nodes(?:\/|$)|settings\/|maintenance\/shrink-database)/.test(path)
    || path === '/api/metrics') {
    await requirePlatformAdmin(event)
  }
})
