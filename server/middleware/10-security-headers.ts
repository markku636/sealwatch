// server/middleware/10-security-headers.ts
// 基本回應標頭加固。每請求產生 nonce，由 server/plugins/10-csp-nonce.ts 補到 SSR script。
// 純函式放在 server/utils/security-headers.ts 供測試使用。

import { randomUUID } from 'node:crypto'
import { buildCsp, needsFrameGuard } from '../utils/security-headers'

export default defineEventHandler(event => {
  const path = getRequestURL(event).pathname
  const headers = event.node.res
  if (headers.headersSent) return
  headers.setHeader('X-Content-Type-Options', 'nosniff')
  headers.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  headers.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (!needsFrameGuard(path)) return
  const nonce = randomUUID()
  // 只存在於本次請求的 context，供 render:response hook 使用。
  ;(event.context as Record<string, unknown>).cspNonce = nonce
  headers.setHeader('X-Frame-Options', 'DENY')
  headers.setHeader('Content-Security-Policy', buildCsp(nonce))
})
