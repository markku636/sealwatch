/**
 * Response details 分頁：每頁 25 筆、頁碼寫在 ?rpage=、可分享／重整保留。
 * 隔離 DB 由 harness 建立（TEST_PG_ADMIN_URL 由主代理帶入，勿寫死別人的 port）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { base, user, workspace, cleanup, request, data, prisma, type Identity, type Scope } from './helpers/http'

test('response details paginate and keep the page in the URL', { timeout: 60000 }, async () => {
  let identity: Identity | undefined
  let scope: Scope | undefined
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    identity = await user('response-pagination')
    scope = await workspace(identity, 'Response pagination')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {
      name: 'Pagination target', type: 'http', url: 'http://127.0.0.1:1/', active: false,
    }))
    const now = Date.now()
    await prisma.heartbeat.createMany({ data: Array.from({ length: 40 }, (_, i) => ({
      monitorId: monitor.data.id, status: 1, ping: 10 + i, coverageSeconds: 60,
      // 24h 以 1440 秒為一個 bucket；每筆間隔 25 分鐘才能落在 40 個不同 bucket。
      time: new Date(now - (i + 1) * 25 * 60_000),
    })) })

    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' })
    await context.addInitScript('globalThis.__name = (fn) => fn')
    await context.addCookies([
      ...identity.cookie.split('; ').map(part => {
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
    try {
      await page.goto(`${base}/monitors/${monitor.data.id}`)
      await page.getByLabel('Response details').locator('summary').press('Enter')
      const rows = page.getByLabel('Response data table').locator('tbody tr')
      await page.waitForFunction(() => document.querySelectorAll('[aria-label="Response data table"] tbody tr').length >= 1)

      assert.equal(await rows.count(), 25, 'first page shows 25 rows')
      assert.match(await page.getByLabel('Response data pagination').innerText(), /Page 1 of 2/)

      await page.getByRole('button', { name: 'Next page' }).click()
      await page.waitForFunction(() => location.search.includes('rpage=2'))
      assert.equal(await rows.count(), 15, 'second page shows remaining 15 rows')
      assert.match(await page.getByLabel('Response data pagination').innerText(), /Page 2 of 2/)

      // 重整後從 URL 還原第 2 頁（可分享）
      await page.reload()
      await page.getByLabel('Response details').locator('summary').press('Enter')
      await page.waitForFunction(() => document.querySelectorAll('[aria-label="Response data table"] tbody tr').length >= 1)
      assert.match(await page.getByLabel('Response data pagination').innerText(), /Page 2 of 2/)

      await page.getByRole('button', { name: 'Previous page' }).click()
      await page.waitForFunction(() => !location.search.includes('rpage'))
      assert.match(await page.getByLabel('Response data pagination').innerText(), /Page 1 of 2/)

      assert.deepEqual(errors, [], 'no page errors')
    } finally {
      await context.close()
    }
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
