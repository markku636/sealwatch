// /security-scan 版面測試的共用動作：帶 cookie 開頁（攔下掃描 API 回固定報告）、切暗色、跑一次掃描。
import type { Browser, Page } from 'playwright'
import { base, type Identity, type Scope } from './http'
import { loginContext } from './monitor-detail-fixtures'

// 掃描 API 攔下來回固定報告：報告區也要看得到（假網址不會真的被掃）
export const MOCK_REPORT = {
  url: 'https://shop.example.com/checkout/payment/confirm?session=abcdef0123456789abcdef0123456789abcdef0123456789',
  finalUrl: 'https://shop.example.com/checkout/payment/confirm?session=abcdef0123456789abcdef0123456789abcdef0123456789',
  host: 'shop.example.com', profile: 'passive', checkedAt: new Date().toISOString(), durationMs: 1840, score: 58, grade: 'D', riskLevel: 'high',
  findings: [
    { key: 'a', rule: 'headers.csp.missing', category: 'headers', severity: 'medium', title: 'Content-Security-Policy is missing', detail: 'No CSP header.', recommendation: 'Add a Content-Security-Policy header.',
      location: { url: 'https://shop.example.com/checkout/payment/confirm?session=abcdef0123456789abcdef0123456789abcdef0123456789' }, evidence: { header: 'content-security-policy', value: 'x'.repeat(180) }, cwe: ['CWE-693'], refs: ['https://owasp.org/www-project-secure-headers/#content-security-policy-and-a-very-long-anchor-name'], tags: [] },
    { key: 'b', rule: 'cookies.attributes', category: 'cookies', severity: 'high', title: 'Session cookie without Secure', detail: 'Cookie sid lacks Secure.', recommendation: 'Set Secure.',
      location: { url: 'https://shop.example.com/' }, evidence: {}, cwe: ['CWE-614'], refs: [], tags: [] },
  ],
  fingerprint: { status: 200, title: '結帳 · 正式環境電商網站', server: 'nginx', technologies: ['nginx', 'WordPress', 'WooCommerce'], finalUrl: 'https://shop.example.com/', redirects: 0 },
  warnings: [], limits: { maxProbes: 6, probesUsed: 0, maxFindings: 100 },
}

export interface ShotOptions { browser: Browser; identity: Identity; scope: Scope; monitorId: number; errors: string[] }
export interface OpenedPage { page: Page; close: () => Promise<void> }

export async function openScanPage(options: ShotOptions, path: string, width: number, locale = 'zh-TW'): Promise<OpenedPage> {
  const context = await loginContext(options.browser, options.identity, options.scope, width)
  await context.addCookies([{ name: 'nuxt-color-mode', value: 'light', url: base }])
  await context.route('**/api/v1/security-scan', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: MOCK_REPORT }) }) : route.continue())
  const page = await context.newPage()
  page.on('pageerror', error => options.errors.push(error.message))
  await page.goto(`${base}${locale === 'en' ? '' : '/' + locale}${path}`, { waitUntil: 'networkidle' })
  await page.locator('#scan-history').waitFor()
  return { page, close: () => context.close() }
}

export async function setDark(page: Page, dark: boolean): Promise<void> {
  await page.evaluate(isDark => { document.documentElement.classList.toggle('dark', isDark); document.documentElement.classList.toggle('light', !isDark) }, dark)
  await page.waitForTimeout(300)
}

export async function runMockScan(page: Page): Promise<void> {
  await page.getByLabel(/目標網址|Target URL/).first().fill('https://shop.example.com/')
  await page.locator('button.btn-primary', { hasText: /執行掃描|Run scan/ }).first().click()
  await page.locator('.print-report-root').waitFor()
}
