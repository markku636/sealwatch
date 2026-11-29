// server/utils/security-headers.ts — CSP／安全標頭的純函式，供 middleware 與單元測試共用。

export const EMBED_PATH = /^\/status\/[^/]+\/embed(?:\/|\?|$)/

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

/** nonce 由 middleware 每請求產生；script-src 不放 unsafe-inline。 */
export function buildCsp(nonce: string): string {
  return `script-src 'self' 'unsafe-eval' 'nonce-${nonce}' blob: https://unpkg.com; ${CSP_BASE}`
}

export function needsFrameGuard(pathname: string): boolean {
  return !EMBED_PATH.test(pathname)
}
