import { test } from 'node:test'
import assert from 'node:assert/strict'
// 純函式：不載入 Nuxt runtime。
import { diffAuditChecks, diffFindings, diffIsEmpty } from '../utils/report-diff'

test('健檢：fail→pass 算改善、pass→warn 算退步，skip 與新增項目不算', () => {
  const diff = diffAuditChecks(
    { checks: [{ id: 'tls', label: 'TLS', status: 'pass' }, { id: 'headers', label: 'Headers', status: 'warn' }, { id: 'dns', label: 'DNS', status: 'skip' }, { id: 'links', label: 'Links', status: 'fail' }] },
    { checks: [{ id: 'tls', label: 'TLS', status: 'fail' }, { id: 'headers', label: 'Headers', status: 'pass' }, { id: 'dns', label: 'DNS', status: 'pass' }] },
  )!
  assert.deepEqual(diff.improved.map(c => `${c.id}:${c.from}->${c.to}`), ['tls:fail->pass'])
  assert.deepEqual(diff.regressed.map(c => `${c.id}:${c.from}->${c.to}`), ['headers:pass->warn'])
  assert.equal(diffAuditChecks({ checks: [] }, null), null)
})

test('安全：以規則＋位置辨識；新增、修好、嚴重度升降，依嚴重度排序', () => {
  const diff = diffFindings(
    { findings: [
      { rule: 'headers.csp.missing', title: 'CSP', severity: 'medium', location: { url: 'https://a/' } },
      { rule: 'vuln.jquery', title: 'jQuery', severity: 'high', location: { url: 'https://a/' } },
      { rule: 'cookies.secure', title: 'Cookie', severity: 'critical', location: { url: 'https://a/', param: 'sid' } },
      { rule: 'tls.protocol.no-tls13', title: 'TLS 1.3', severity: 'info', location: { host: 'a' } },
    ] },
    { findings: [
      { rule: 'headers.csp.missing', title: 'CSP', severity: 'medium', location: { url: 'https://a/' } },
      { rule: 'cookies.secure', title: 'Cookie', severity: 'high', location: { url: 'https://a/', param: 'sid' } },
      { rule: 'tls.protocol.no-tls13', title: 'TLS 1.3', severity: 'low', location: { host: 'a' } },
      { rule: 'headers.hsts.missing', title: 'HSTS', severity: 'medium', location: { url: 'https://a/' } },
    ] },
  )!
  assert.deepEqual(diff.added.map(f => f.rule), ['vuln.jquery'])
  assert.deepEqual(diff.fixed.map(f => f.rule), ['headers.hsts.missing'])
  assert.deepEqual(diff.escalated.map(f => `${f.rule}:${f.from}->${f.severity}`), ['cookies.secure:high->critical'])
  assert.deepEqual(diff.reduced.map(f => `${f.rule}:${f.from}->${f.severity}`), ['tls.protocol.no-tls13:low->info'])
  assert.equal(diffIsEmpty(diff), false)
  assert.equal(diffIsEmpty(diffFindings({ findings: [] }, { findings: [] })), true)
  assert.equal(diffIsEmpty(null), true)
})

test('insight diff lists new and resolved issues and category score changes', async () => {
  const {diffInsights, diffIsEmpty} = await import('../utils/report-diff')
  const issue = (id: string, severity: string) => ({id, title:id, severity, category:'seo'})
  const before = {insights:{categories:{performance:{score:80}, seo:{score:60}}, issues:[issue('h1-missing', 'warning'), issue('csp', 'warning'), issue('lang-missing', 'notice')]}}
  const after = {insights:{categories:{performance:{score:80}, seo:{score:70}}, issues:[issue('lang-missing', 'notice'), issue('noindex', 'error'), issue('favicon', 'notice')]}}
  const diff = diffInsights(after, before)!
  assert.deepEqual(diff.added.map(i => i.id), ['noindex', 'favicon'], 'errors first')
  assert.deepEqual(diff.resolved.map(i => i.id), ['csp', 'h1-missing'])
  assert.deepEqual(diff.scores, [{category:'seo', from:60, to:70}])
  assert.equal(diffInsights(after, {}), null, 'older reports without insights are not compared')
  assert.equal(diffIsEmpty(diffInsights(after, after)), true)
})
