/**
 * 表單控制項必須有可存取名稱（WCAG 3.3.2 / 4.1.2）。
 * 先前 `<label class="input-label">` 只是可見的兄弟節點，沒有 for／包住 input，
 * 螢幕閱讀器讀不到名稱。此測試守住修法（aria-label）。
 *
 * harness 由主代理帶 TEST_PG_ADMIN_URL=...55465（不要寫死 55464）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { base, user, workspace, cleanup, type Identity, type Scope } from './helpers/http'

/** 回傳「可見但沒有可存取名稱」的控制項 outerHTML，供診斷。 */
const UNLABELED = `(() => {
  var out = []
  var nodes = document.querySelectorAll('input, select, textarea')
  for (var i = 0; i < nodes.length; i++) {
    var n = nodes[i]
    var r = n.getBoundingClientRect()
    if (r.width < 2 || r.height < 2 || n.type === 'hidden' || n.disabled) continue
    var id = n.id
    var associated = id ? document.querySelector('label[for="' + CSS.escape(id) + '"]') : null
    var wrapped = n.closest('label')
    var named = !!(
      n.getAttribute('aria-label') ||
      n.getAttribute('aria-labelledby') ||
      n.getAttribute('title') ||
      n.getAttribute('placeholder') ||
      associated ||
      wrapped
    )
    if (!named) out.push(n.outerHTML.slice(0, 120))
  }
  return JSON.stringify(out)
})()`

test('visible form controls have accessible names on key pages', { timeout: 120000 }, async () => {
  let owner: Identity | undefined
  let scope: Scope | undefined
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    owner = await user('form-labels-a11y')
    scope = await workspace(owner, 'Form labels a11y')
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' })
    await context.addInitScript('globalThis.__name = (fn) => fn')
    await context.addCookies([
      ...owner.cookie.split('; ').map(part => {
        const i = part.indexOf('=')
        return { name: part.slice(0, i), value: part.slice(i + 1), url: base }
      }),
      { name: 'workspace_id', value: String(scope.workspaceId), url: base },
      { name: 'environment_id', value: String(scope.environmentId), url: base },
    ])
    await context.route('**/*', route =>
      ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort(),
    )
    const page = await context.newPage()
    try {
      // 主要建立表單：等 hydration 後所有欄位都渲染出來。
      await page.goto(`${base}/monitors/add`)
      await page.getByText('Monitor Type', { exact: false }).first().waitFor()
      await page.waitForTimeout(300)
      let unlabeled: string[] = JSON.parse(await page.evaluate(UNLABELED))
      assert.deepEqual(unlabeled, [], `unlabeled controls on /monitors/add: ${JSON.stringify(unlabeled)}`)
      for (const label of ['Monitor type', 'Check interval (seconds)', 'Timeout (seconds)', 'Max retries']) {
        assert.ok((await page.getByLabel(label, { exact: false }).count()) >= 1, `missing label: ${label}`)
      }

      // site-compare 專用欄位。
      await page.goto(`${base}/monitors/add?type=site-compare`)
      await page.getByRole('heading', { name: 'Compare two sites', exact: true }).waitFor()
      await page.waitForTimeout(300)
      unlabeled = JSON.parse(await page.evaluate(UNLABELED))
      assert.deepEqual(unlabeled, [], `unlabeled controls on site-compare form: ${JSON.stringify(unlabeled)}`)

      // 帳號安全：密碼欄位。
      await page.goto(`${base}/settings/security`)
      await page.getByRole('heading', { name: 'Two-Factor Authentication', exact: true }).waitFor()
      await page.waitForTimeout(300)
      unlabeled = JSON.parse(await page.evaluate(UNLABELED))
      assert.deepEqual(unlabeled, [], `unlabeled controls on /settings/security: ${JSON.stringify(unlabeled)}`)
      assert.ok((await page.getByLabel('Current password').count()) >= 1, 'missing Current password label')
      assert.ok((await page.getByLabel('New password').count()) >= 1, 'missing New password label')

      // 一般設定：時區下拉。
      await page.goto(`${base}/settings/general`)
      await page.getByRole('heading', { name: 'General Settings', exact: true }).waitFor()
      await page.waitForTimeout(300)
      unlabeled = JSON.parse(await page.evaluate(UNLABELED))
      assert.deepEqual(unlabeled, [], `unlabeled controls on /settings/general: ${JSON.stringify(unlabeled)}`)
      assert.ok((await page.getByLabel('Display timezone').count()) >= 1, 'missing Display timezone label')
    } finally {
      await context.close()
    }
  } finally {
    await browser.close()
    if (owner && scope) await cleanup([owner], [scope])
  }
})
