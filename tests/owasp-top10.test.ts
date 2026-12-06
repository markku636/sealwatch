import { test } from 'node:test'
import assert from 'node:assert/strict'
import { owaspFor, owaspSummary } from '../shared/owasp-top10'

test('CWE 優先，對不到才依類別推定', () => {
  assert.deepEqual(owaspFor({ cwe: ['CWE-327'], category: 'tls' }), { id: 'A02', name: 'Cryptographic Failures', inferred: false })
  assert.deepEqual(owaspFor({ cwe: ['cwe-1004'], category: 'cookies' }), { id: 'A05', name: 'Security Misconfiguration', inferred: false })
  assert.equal(owaspFor({ cwe: ['CWE-295'], category: 'tls' })!.id, 'A07', '憑證驗證在官方清單屬 A07')
  assert.equal(owaspFor({ cwe: ['CWE-1104'], category: 'vulnerabilities' })!.id, 'A06')
  assert.deepEqual(owaspFor({ cwe: ['CWE-693'], category: 'headers' }), { id: 'A05', name: 'Security Misconfiguration', inferred: true })
  assert.equal(owaspFor({ cwe: [], category: 'unknown' as any }), null)
})

test('彙總列出全部 10 類、數量與最高嚴重度、是否全為推定', () => {
  const rows = owaspSummary([
    { cwe: ['CWE-327'], category: 'tls', severity: 'medium' },
    { cwe: ['CWE-319'], category: 'tls', severity: 'high' },
    { cwe: ['CWE-693'], category: 'headers', severity: 'low' },
    { cwe: [], category: 'nope' as any, severity: 'critical' },
  ])
  assert.equal(rows.length, 10)
  assert.deepEqual(rows.find(r => r.id === 'A02'), { id: 'A02', name: 'Cryptographic Failures', count: 2, maxSeverity: 'high', inferredOnly: false })
  assert.deepEqual(rows.find(r => r.id === 'A05'), { id: 'A05', name: 'Security Misconfiguration', count: 1, maxSeverity: 'low', inferredOnly: true })
  assert.deepEqual(rows.find(r => r.id === 'A03'), { id: 'A03', name: 'Injection', count: 0, maxSeverity: null, inferredOnly: false })
})
