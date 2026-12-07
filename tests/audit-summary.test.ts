import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localizeAuditSummary } from '../utils/audit-summary'

const t = (key: string, params: Record<string, unknown> = {}) => `<${key.replace(/\{(\w+)\}/g, (_, name) => `[${params[name]}]`)}>`

test('健檢摘要在地化：已知格式轉成翻譯 key；不認得的原樣', () => {
  assert.equal(localizeAuditSummary('Missing 2: CSP, Permissions-Policy', t), '<Missing [2]: [CSP, Permissions-Policy]>')
  assert.equal(localizeAuditSummary('All 6 checks present', t), '<All [6] checks present>')
  assert.equal(localizeAuditSummary("Let's Encrypt · 42 days remaining", t), "<[Let's Encrypt] · [42] days remaining>")
  assert.equal(localizeAuditSummary('連線失敗：TIMEOUT', t), '<Connection failed: [TIMEOUT]>')
  assert.equal(localizeAuditSummary('8 checked · 1 broken · 0 mixed-content', t), '<[8] checked · [1] broken · [0] mixed content>')
  assert.equal(localizeAuditSummary('robots.txt OK · sitemap 120 URLs', t), '<robots.txt OK> · <sitemap: [120] URLs>')
  assert.equal(localizeAuditSummary('robots.txt blocks this page · sitemap unreachable', t), '<robots.txt blocks this page> · <sitemap unreachable>')
  assert.equal(localizeAuditSummary('缺少 HSTS', t), '<Missing [HSTS]>')
  assert.equal(localizeAuditSummary('HTTP 200 · 120 ms', t), 'HTTP 200 · 120 ms', 'nothing to translate')
  assert.equal(localizeAuditSummary('something new', t), 'something new')
  assert.equal(localizeAuditSummary(undefined, t), '')
})
