// server/plugins/10-csp-nonce.ts
// 把 middleware 產生的 nonce 補到最終 SSR HTML 的所有 <script>（含 payload 與 SPA fallback），
// 讓 CSP 可以不用 script-src 'unsafe-inline'。
// 用 render:response 而非 render:html，因為 Nuxt 的 payload script 是在 render:html 之後才加入。

export default defineNitroPlugin(nitro => {
  nitro.hooks.hook('render:response', (response: { body?: unknown }, options: { event?: any }) => {
    const nonce = options?.event?.context?.cspNonce
    if (typeof nonce !== 'string' || !nonce || typeof response.body !== 'string') return
    response.body = response.body.replace(/<script(?![^>]*\snonce=)(?=[\s>])/g, `<script nonce="${nonce}"`)
  })
})
