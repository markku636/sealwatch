import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildCsp, needsFrameGuard } from '../server/utils/security-headers'

test('CSP 使用 nonce 且不含 script-src unsafe-inline', () => {
  const csp = buildCsp('abc-123')
  assert.match(csp, /script-src 'self' 'unsafe-eval' 'nonce-abc-123'/)
  assert.ok(!/script-src[^;]*unsafe-inline/.test(csp))
  assert.match(csp, /style-src 'self' 'unsafe-inline'/)
  assert.match(csp, /font-src 'self' data:/)
  assert.ok(!csp.includes('unpkg.com'))
  assert.match(csp, /frame-ancestors 'self'/)
})

test('embed 頁不設 frame guard，一般頁面設', () => {
  assert.equal(needsFrameGuard('/status/demo'), true)
  assert.equal(needsFrameGuard('/status/demo/embed'), false)
  assert.equal(needsFrameGuard('/status/demo/embed?x=1'), false)
  assert.equal(needsFrameGuard('/dashboard'), true)
})
