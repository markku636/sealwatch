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

test('健檢證據行在地化：robots／sitemap／TLS 等常見格式', () => {
  assert.equal(localizeAuditSummary('robots.txt：3 條 Disallow、1 條 Allow（User-agent: *）', t), '<robots.txt: [3] Disallow and [1] Allow rules (User-agent: *)>')
  assert.equal(localizeAuditSummary('sitemap：120 個網址（https://a.example/sitemap.xml）', t), '<Sitemap: [120] URLs ([https://a.example/sitemap.xml])>')
  assert.equal(localizeAuditSummary('https://a.example/sitemap.xml 不是 sitemap XML（回的是 HTML）', t), '<[https://a.example/sitemap.xml] is not sitemap XML (it returns HTML)>')
  assert.equal(localizeAuditSummary('https://a.example/s.xml 不是 sitemap XML（找不到 <urlset> 或 <sitemapindex>）', t), '<[https://a.example/s.xml] is not sitemap XML (no <urlset> or <sitemapindex>)>')
  assert.equal(localizeAuditSummary('到期：2027-01-31', t), '<Expires: [2027-01-31]>')
  assert.equal(localizeAuditSummary('robots.txt 禁止爬取 /shop——搜尋引擎不會收錄這一頁', t), '<robots.txt disallows [/shop]; search engines will not index this page>')
  assert.equal(localizeAuditSummary('缺少或異常：title', t), '<Missing or invalid: [title]>')
})

test('比較表格子：健檢列兩段翻譯、其他格子有 key 才翻', async () => {
  const { localizeCompareCell } = await import('../utils/audit-summary')
  const te = (key: string) => key === 'missing'
  assert.equal(localizeCompareCell('audit', 'warn · Missing 1: CSP', t, te), '<WARN> · <Missing [1]: [CSP]>')
  assert.equal(localizeCompareCell('seo', 'missing', t, te), '<missing>')
  assert.equal(localizeCompareCell('seo', '52 chars', t, te), '52 chars')
})
