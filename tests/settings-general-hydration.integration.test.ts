/**
 * /settings/general 的「Auto: <browser timezone>」若直接在 template 用
 * Intl.DateTimeFormat().resolvedOptions().timeZone，SSR（UTC）與 client（例如 Asia/Taipei）
 * 會渲染不同文字，造成 Vue hydration mismatch console error。
 *
 * 本測試守住：SSR 必須用固定佔位文字，瀏覽器時區只能在 onMounted 後填入。
 * harness 由主代理帶 TEST_PG_ADMIN_URL=...55465（不要寫死 55464，那是別的 session 的）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { base, user, workspace, cleanup, type Identity, type Scope } from './helpers/http'

test('settings general hydrates without mismatch and shows the browser timezone', { timeout: 120000 }, async () => {
  let owner: Identity | undefined
  let scope: Scope | undefined
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    owner = await user('settings-general-hydration')
    scope = await workspace(owner, 'Settings general hydration')

    // 刻意讓 client 時區不同於 SSR（server 為 UTC），這樣舊寫法才會真的產生 hydration mismatch。
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      colorScheme: 'light',
      timezoneId: 'Asia/Taipei',
    })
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
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text())
    })

    try {
      await page.goto(`${base}/settings/general`)
      await page.getByRole('heading', { name: 'General Settings', exact: true }).waitFor()
      // 等 onMounted 的 $fetch 與時區填入都完成，避免撈到尚未更新的佔位文字。
      await page.waitForFunction(() => {
        const option = document.querySelector('option[value="auto"]')
        return !!option && !/browser default/.test(option.textContent || '')
      }, null, { timeout: 10000 })

      const autoLabel = (await page.locator('option[value="auto"]').textContent()) || ''
      assert.ok(!autoLabel.includes('browser default'), `timezone should be filled after mount, got: ${autoLabel}`)
      assert.ok(autoLabel.startsWith('Auto:'), `unexpected label: ${autoLabel}`)

      const hydration = errors.filter(message => /hydration|mismatch/i.test(message))
      assert.deepEqual(hydration, [], `no hydration errors, got: ${JSON.stringify(hydration)}`)
      assert.deepEqual(errors.filter(m => /pageerror|uncaught/i.test(m)), [], 'no uncaught page errors')
    } finally {
      await context.close()
    }
  } finally {
    await browser.close()
    if (owner && scope) await cleanup([owner], [scope])
  }
})
