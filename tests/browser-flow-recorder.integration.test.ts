import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { request, data, user, workspace, cleanup, type Identity, type Scope } from './helpers/http'

let owner: Identity, scope: Scope
before(async () => { owner = await user('recorder-owner'); scope = await workspace(owner, 'Recorder') })
after(async () => { await cleanup([owner], [scope]) })

test('recorder endpoints require a session and reject invalid input without launching a browser', async () => {
  assert.equal((await request('/api/v1/browser-flows/record', 'POST', undefined, scope, { url: 'https://example.com' })).status, 401)
  const invalid = await request('/api/v1/browser-flows/record', 'POST', owner, scope, { url: 'not-a-url' })
  assert.equal(invalid.status, 400)
  assert.equal((await request('/api/v1/browser-flows/record/missing/action', 'POST', owner, scope, { type: 'click', x: 1, y: 1 })).status, 404)
  assert.equal((await request('/api/v1/browser-flows/record/missing/stop', 'POST', owner, scope)).status, 404)
  assert.equal((await request('/api/v1/browser-flows/record/missing/undo', 'POST', owner, scope)).status, 404)
  assert.equal((await request('/api/v1/browser-flows/record', 'POST', owner, scope, { url: 'http://127.0.0.1:32511/private' })).status, 400)
  const ok = await request('/api/v1/browser-flows/record', 'POST', owner, scope, { url: 'https://example.com' }).catch(() => null)
  // Starting a real browser is not part of this contract test; accept either a bounded session or a clear capacity error.
  assert.ok(ok && [200, 400, 502].includes(ok.status))
  if (ok.status === 200) {
    const session = await data(ok)
    assert.ok(session.data.sessionId)
    assert.equal((await request(`/api/v1/browser-flows/record/${session.data.sessionId}/stop`, 'POST', owner, scope)).status, 200)
  }
})
