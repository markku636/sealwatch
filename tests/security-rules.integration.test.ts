import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { prisma, request, data, user, workspace, cleanup, type Identity, type Scope } from './helpers/http'

let owner: Identity, scope: Scope
const custom = {
  key: 'custom-test-rule', source: 'Custom', sourceUrl: 'https://nvd.nist.gov/', product: 'TestProduct',
  signature: 'testproduct', maxVersion: '1.0.0', severity: 'low', title: 'Test rule', detail: 'Test detail',
  recommendation: 'Upgrade', refs: [], cwe: [], active: true,
}

before(async () => { owner = await user('sec-rules'); scope = await workspace(owner, 'Security rules') })
after(async () => { await cleanup([owner], [scope]) })

test('rules can be enabled and disabled in bulk, with bounded input', async () => {
  const bulkRule = { ...custom, key: 'bulk-test-rule', product: 'BulkProduct', signature: 'bulkproduct' }
  const created = await data(await request('/api/v1/security-rules', 'POST', owner, scope, bulkRule))
  const id = created.data.id

  const disabled = await data(await request('/api/v1/security-rules/bulk', 'POST', owner, scope, { ids: [id], active: false }))
  assert.equal(disabled.updated, 1)
  let list = await data(await request('/api/v1/security-rules', 'GET', owner, scope))
  assert.equal(list.data.find((rule: any) => rule.id === id)?.active, false)

  const enabled = await data(await request('/api/v1/security-rules/bulk', 'POST', owner, scope, { ids: [id], active: true }))
  assert.equal(enabled.updated, 1)
  list = await data(await request('/api/v1/security-rules', 'GET', owner, scope))
  assert.equal(list.data.find((rule: any) => rule.id === id)?.active, true)

  assert.equal((await request('/api/v1/security-rules/bulk', 'POST', owner, scope, { ids: [], active: true })).status, 400)
  assert.equal((await request('/api/v1/security-rules/bulk', 'POST', undefined, scope, { ids: [id], active: true })).status, 401)
  assert.equal((await request(`/api/v1/security-rules/${id}`, 'DELETE', owner, scope)).status, 200)
})

test('dry-run previews feed changes without writing', async () => {
  const before = await data(await request('/api/v1/security-rules', 'GET', owner, scope))
  const preview = await data(await request('/api/v1/security-rules/update', 'POST', owner, scope, {
    live: true, sources: ['OWASP Top 10'], dryRun: true,
  }))
  assert.equal(preview.dryRun, true)
  assert.ok(preview.preview.create >= 0)
  assert.ok(Array.isArray(preview.preview.samples))
  const after = await data(await request('/api/v1/security-rules', 'GET', owner, scope))
  assert.equal(after.data.length, before.data.length)
})

test('feed keys are write-only and encrypted at rest', async () => {
  const before = await data(await request('/api/v1/security-rules/keys', 'GET', owner, scope))
  assert.equal(before.data.nvdApiKeyConfigured, false)
  const saved = await data(await request('/api/v1/security-rules/keys', 'PUT', owner, scope, { nvdApiKey: 'nvd-secret-value' }))
  assert.equal(saved.data.nvdApiKeyConfigured, true)
  const after = await data(await request('/api/v1/security-rules/keys', 'GET', owner, scope))
  assert.equal(after.data.nvdApiKeyConfigured, true)
  assert.ok(!JSON.stringify(after).includes('nvd-secret-value'))
  const dbRow = await prisma.setting.findUnique({ where: { key: 'securityFeedNvdKey' } })
  assert.ok(dbRow?.value?.startsWith('enc:v1:'))
  assert.equal((await request('/api/v1/security-rules/keys', 'PUT', owner, scope, { nvdApiKey: '' })).status, 200)
  const cleared = await data(await request('/api/v1/security-rules/keys', 'GET', owner, scope))
  assert.equal(cleared.data.nvdApiKeyConfigured, false)
  assert.equal((await request('/api/v1/security-rules/keys', 'PUT', undefined, scope, { nvdApiKey: 'x' })).status, 401)
})

test('rule test matches locally and stays scoped to editors', async () => {
  const payload = {
    ...custom, key: 'test-match-rule', product: 'TestProduct', signature: 'testproduct',
    maxVersion: '1.0.0', sample: 'TestProduct 1.0.0 detected',
  }
  const matched = await data(await request('/api/v1/security-rules/test', 'POST', owner, scope, payload))
  assert.equal(matched.data.matched, true)
  assert.equal(matched.data.version, '1.0.0')
  const noMatch = await data(await request('/api/v1/security-rules/test', 'POST', owner, scope, { ...payload, sample: 'nothing relevant' }))
  assert.equal(noMatch.data.matched, false)
  assert.equal((await request('/api/v1/security-rules/test', 'POST', undefined, scope, payload)).status, 401)
})

test('security rules can be updated from curated sources, maintained and exported', async () => {
  const updated = await data(await request('/api/v1/security-rules/update', 'POST', owner, scope))
  assert.ok(updated.created >= 5)
  assert.ok(updated.version)
  const list = await data(await request('/api/v1/security-rules', 'GET', owner, scope))
  assert.equal(list.catalog.version, updated.version)
  assert.ok(list.catalog.builtInCount >= 5)
  assert.ok(list.catalog.sources.includes('NVD'))
  assert.ok(list.catalog.lastSyncedAt)
  assert.ok(list.data.some((rule: any) => rule.source === 'NVD'))
  assert.ok(list.data.some((rule: any) => rule.source === 'CISA KEV'))
  assert.ok(list.data.every((rule: any) => rule.sourceUrl))

  const created = await data(await request('/api/v1/security-rules', 'POST', owner, scope, custom))
  assert.equal(created.data.key, custom.key)
  const patched = await data(await request(`/api/v1/security-rules/${created.data.id}`, 'PUT', owner, scope, { ...custom, active: false }))
  assert.equal(patched.data.active, false)
  const imported = await data(await request('/api/v1/security-rules/import', 'POST', owner, scope, { rules: [custom] }))
  assert.equal(imported.imported, 0) // duplicate key skipped

  const exported = await (await request('/api/v1/security-rules/export', 'GET', owner, scope)).text()
  assert.ok(exported.includes('custom-test-rule'))
  assert.ok(exported.includes('https://nvd.nist.gov/'))

  assert.equal((await request(`/api/v1/security-rules/${created.data.id}`, 'DELETE', owner, scope)).status, 200)
  assert.equal((await request('/api/v1/security-rules/update', 'POST', undefined, scope)).status, 401)
})
