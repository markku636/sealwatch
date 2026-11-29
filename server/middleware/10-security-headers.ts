// server/middleware/10-security-headers.ts
// 基本回應標頭加固。Security scan 對本站的實測發現缺 X-Content-Type-Options／Referrer-Policy／X-Frame-Options。
// 每個 HTML 請求產生 nonce，由 server/plugins/10-csp-nonce.ts 補到 inline script 上，
// 因此 script-src 不需要 unsafe-inline。style 仍保留 unsafe-inline（Nuxt 會注入 inline style）。
// /status/<slug>/embed 供第三方 iframe 嵌入，因此不設 X-Frame-Options／frame-ancestors，其餘標頭仍套用。

import { randomUUID } from 'node:crypto'

const EMBED_PATH = /^\/status\/[^/]+\/embed(?:\/|\?|$)/
const CSP_BASE = [
  "default-src 'self'", "base-uri 'self'", "object-src 'none'",
  // /api-docs 的 Swagger UI 從 unpkg 載入；其餘頁面仍只允許本站資源。
  "style-src 'self' 'unsafe-inline' https://unpkg.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://unpkg.com",
  "connect-src 'self' ws: wss: https:",
  "worker-src 'self' blob:",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ')

export default defineEventHandler(event => {
  const path = getRequestURL(event).pathname
  const headers = event.node.res
  if (!headers.headersSent) {
    headers.setHeader('X-Content-Type-Options', 'nosniff')
    headers.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    headers.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    if (!EMBED_PATH.test(path)) {
      const nonce = randomUUID()
      // 給 server/plugins/10-csp-nonce.ts 用；只存在於本次請求的 context。
      ;(event.context as Record<string, unknown>).cspNonce = nonce
      const csp = `script-src 'self' 'unsafe-eval' 'nonce-${nonce}' blob: https://unpkg.com; ${CSP_BASE}`
      headers.setHeader('X-Frame-Options', 'DENY')
      headers.setHeader('Content-Security-Policy', csp)
    }
  }
})
