import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { base, user, workspace, cleanup, request, data, prisma, type Identity, type Scope } from './helpers/http'

// 計劃書 20261212-0010 P1：/monitors/add?type=bruno-suite 選既有 collection、排序、設失敗策略後建立；編輯頁還原順序。
// （P2 會在這支補「表單內匯入」與拖曳排序）
test('bruno-suite monitor is created from the form with ordered existing collections', { timeout: 180000 }, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    identity = await user('bruno-suite-form')
    scope = await workspace(identity, 'Bruno suite form')
    const ids: Record<string, number> = {}
    for (const name of ['Alpha flow', 'Beta flow', 'Gamma flow']) {
      const body = { collectionId: 'form-suites', name, files: [
        { path: 'bruno.json', content: JSON.stringify({ name, version: '1', type: 'collection' }) },
        { path: 'ping.bru', content: 'meta {\n  name: Ping\n  type: http\n  seq: 1\n}\n\nget {\n  url: https://example.com/ping\n  body: none\n  auth: none\n}\n' },
      ] }
      const preview = await data(await request('/api/v1/bruno/tests/preview', 'POST', identity, scope, body))
      ids[name] = (await data(await request('/api/v1/bruno/tests', 'POST', identity, scope, { ...body, digest: preview.digest }))).data.id
    }

    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return { name: part.slice(0, i), value: part.slice(i + 1), url: base } }),
      { name: 'workspace_id', value: String(scope.workspaceId), url: base }, { name: 'environment_id', value: String(scope.environmentId), url: base }])
    await context.route('**/*', route => ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/add?type=bruno-suite`)
    await page.getByTestId('bruno-suite-settings').waitFor()
    await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Create Monitor' && !(b as HTMLButtonElement).disabled))
    assert.equal(await page.getByLabel('Monitor type').inputValue(), 'bruno-suite')
    assert.equal(await page.getByLabel('Check interval (seconds)').inputValue(), '900')
    assert.equal(await page.getByLabel('Timeout (seconds)').inputValue(), '110')
    await page.getByPlaceholder('My Monitor', { exact: true }).fill('Form suite')

    // 沒選 collection 就送出 → 區塊內提示、不建立
    await page.getByRole('button', { name: 'Create Monitor', exact: true }).click()
    await page.getByTestId('bruno-suite-error').waitFor()
    assert.match(await page.getByTestId('bruno-suite-error').innerText(), /at least one collection/)

    // 加入 Beta、Alpha，再把 Alpha 移到第一個；失敗策略選 stop
    const select = page.getByTestId('bruno-suite-add-select')
    await page.waitForFunction(() => (document.querySelector('[data-testid="bruno-suite-add-select"]') as HTMLSelectElement | null)?.options.length === 4)
    for (const name of ['Beta flow', 'Alpha flow']) {
      await select.selectOption(String(ids[name]))
      await page.getByTestId('bruno-suite-add').click()
    }
    await page.getByTestId('bruno-suite-row').nth(1).getByTestId('bruno-suite-move-up').click()
    assert.deepEqual(await page.getByTestId('bruno-suite-row').evaluateAll(rows => rows.map(row => row.getAttribute('data-suite-id'))), [String(ids['Alpha flow']), String(ids['Beta flow'])])
    await page.getByTestId('bruno-suite-on-failure-stop').check()
    assert.equal(await page.getByTestId('bruno-suite-error').count(), 0)
    await page.screenshot({ path: '.data/validation-logs/bruno-suite-form.png', fullPage: true })
    await page.getByRole('button', { name: 'Create Monitor', exact: true }).click()
    await page.waitForURL(/\/monitors\/\d+$/)
    const monitorId = Number(new URL(page.url()).pathname.split('/').at(-1))

    const saved = await data(await request(`/api/v1/monitors/${monitorId}`, 'GET', identity, scope))
    assert.equal(saved.data.type, 'bruno-suite')
    assert.equal(saved.data.interval, 900)
    assert.equal(saved.data.timeout, 110)
    assert.deepEqual(JSON.parse(saved.data.body), { version: 1, suiteIds: [ids['Alpha flow'], ids['Beta flow']], onFailure: 'stop' })
    const linked = await prisma.brunoTestSuite.findMany({ where: { monitorId }, orderBy: { position: 'asc' }, select: { id: true } })
    assert.deepEqual(linked.map(row => row.id), [ids['Alpha flow'], ids['Beta flow']])

    // 編輯頁還原順序；可加入的只剩 Gamma
    await page.goto(`${base}/monitors/${monitorId}/edit`)
    await page.getByTestId('bruno-suite-row').first().waitFor()
    await page.waitForFunction(() => (document.querySelector('[data-testid="bruno-suite-add-select"]') as HTMLSelectElement | null)?.options.length === 2)
    assert.deepEqual(await page.getByTestId('bruno-suite-row').evaluateAll(rows => rows.map(row => row.getAttribute('data-suite-id'))), [String(ids['Alpha flow']), String(ids['Beta flow'])])
    assert.ok(await page.getByTestId('bruno-suite-on-failure-stop').isChecked())
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
