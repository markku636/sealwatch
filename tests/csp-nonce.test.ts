import { test } from 'node:test'
import assert from 'node:assert/strict'

// Nitro 的全域 auto-import 在純 node:test 不存在，先替換成直接回傳 plugin factory。
;(globalThis as any).defineNitroPlugin = (factory: unknown) => factory
const { default: plugin } = await import('../server/plugins/10-csp-nonce')

type Hook = (response: { body?: unknown }, options: { event?: any }) => void

function register(): Hook {
  let hook: Hook | undefined
  plugin({ hooks: { hook: (name: string, fn: Hook) => { if (name === 'render:response') hook = fn } } } as any)
  return hook!
}

test('render:response adds the nonce to every script, including the Nuxt payload', () => {
  const hook = register()
  const body = '<html><head><script src="/_nuxt/app.js"></script></head><body>'
    + '<script>window.__NUXT__={}</script>'
    + '<script type="application/json" id="__NUXT_DATA__">{}</script></body></html>'
  const response: { body?: unknown; headers?: Record<string, unknown> } = {
    body, headers: { 'content-type': 'text/html;charset=utf-8', 'x-powered-by': 'Nuxt' },
  }
  hook(response, { event: { context: { cspNonce: 'nonce-123' } } })
  assert.ok(!('x-powered-by' in (response.headers || {})))
  const html = String(response.body)
  assert.equal((html.match(/nonce="nonce-123"/g) || []).length, 3)
  assert.ok(!html.includes('<script src'))
  assert.ok(!html.includes('<script>'))
})

test('no event context or non-string body is left untouched', () => {
  const hook = register()
  const withoutContext = { body: '<script>x</script>' }
  hook(withoutContext, {})
  assert.equal(withoutContext.body, '<script>x</script>')
  const withContext = { body: { raw: '<script>' } }
  hook(withContext, { event: { context: { cspNonce: 'abc' } } })
  assert.deepEqual(withContext.body, { raw: '<script>' })
})
