import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { chromium } from 'playwright'
import { base, user, workspace, cleanup, request, data, prisma, type Identity, type Scope } from './helpers/http'

// 計劃書 20261212-0010 P2：bruno-suite 監控詳情頁在「報告與發現」顯示每次檢查、每個 collection 的逐步結果；
// 切換歷史換成那次的報告；JSON／CSV／HTML 下載可用；沒有報告時是 ReportEmpty 空狀態。
test('bruno-suite monitor detail shows per-collection step reports with history and downloads', { timeout: 240000 }, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  let failing = false
  const fixture = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/login') return res.end(JSON.stringify({ token: 'detail-secret-token' }))
    if (req.url === '/orders') { res.statusCode = failing ? 500 : 200; return res.end('{}') }
    res.statusCode = 404
    res.end('{}')
  })
  await new Promise<void>(resolve => fixture.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(fixture.address() as any).port}`
  const bru = (name: string, seq: number, method: string, path: string) =>
    `meta {\n  name: ${name}\n  type: http\n  seq: ${seq}\n}\n\n${method} {\n  url: ${origin}${path}\n  body: none\n  auth: none\n}\n\nassert {\n  res.status: eq 200\n}\n`
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    identity = await user('bruno-suite-detail')
    scope = await workspace(identity, 'Bruno suite detail')
    const suite = async (name: string, files: Array<{ path: string; content: string }>) => {
      const body = { collectionId: 'detail-suites', name, files: [{ path: 'bruno.json', content: JSON.stringify({ name, version: '1', type: 'collection' }) }, ...files] }
      const preview = await data(await request('/api/v1/bruno/tests/preview', 'POST', identity, scope, body))
      return (await data(await request('/api/v1/bruno/tests', 'POST', identity, scope, { ...body, digest: preview.digest }))).data.id as number
    }
    const login = await suite('Login flow', [{ path: 'login.bru', content: bru('Login', 1, 'post', '/login') }])
    const checkout = await suite('Checkout', [{ path: 'order.bru', content: bru('Create order', 1, 'post', '/orders') }])
    // 暫停建立：先看空狀態，再手動觸發排程檢查
    const monitorId = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {
      name: 'Detail suite', type: 'bruno-suite', active: false, body: JSON.stringify({ version: 1, suiteIds: [login, checkout], onFailure: 'continue' }),
    }))).data.id as number

    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return { name: part.slice(0, i), value: part.slice(i + 1), url: base } }),
      { name: 'workspace_id', value: String(scope.workspaceId), url: base }, { name: 'environment_id', value: String(scope.environmentId), url: base }])
    await context.route('**/*', route => ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))

    await page.goto(`${base}/monitors/${monitorId}`)
    const card = page.getByTestId('bruno-suite-runs')
    await card.getByTestId('report-empty-state').waitFor()
    assert.ok(await page.getByTestId('detail-section-reports').isVisible(), '放在「報告與發現」區塊')
    // 報告區塊排在趨勢之前（分數型監控的順序）
    const order = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid^="detail-section-"]')).map(node => node.getAttribute('data-testid')))
    assert.ok(order.indexOf('detail-section-reports') < order.indexOf('detail-section-trend'), order.join(','))

    // 兩次排程檢查：先全過，再讓 Checkout 失敗
    await data(await request(`/api/v1/monitors/${monitorId}/resume`, 'POST', identity, scope))
    // 恢復時排程可能已經領走（409 也行）
    assert.ok([200, 409].includes((await request(`/api/v1/monitors/${monitorId}/check-now`, 'POST', identity, scope)).status))
    const waitBeats = async (count: number) => {
      const deadline = Date.now() + 60000
      for (;;) {
        const rows = await prisma.heartbeat.findMany({ where: { monitorId }, orderBy: { id: 'asc' } })
        if (rows.length >= count) return rows
        if (Date.now() > deadline) throw new Error(`waiting for ${count} heartbeat(s); have ${rows.length}`)
        await new Promise(resolve => setTimeout(resolve, 250))
      }
    }
    const [first] = await waitBeats(1)
    assert.equal(first!.status, 1, first!.msg || '')
    failing = true
    await data(await request(`/api/v1/monitors/${monitorId}/check-now`, 'POST', identity, scope))
    const beats = await waitBeats(2)
    assert.equal(beats[1]!.status, 0)

    await page.reload()
    await card.getByTestId('bruno-suite-check').first().waitFor()
    assert.equal(await card.getByTestId('bruno-suite-check').count(), 2)
    // 最新一次（失敗）：每個 collection 一列，失敗的預設展開並顯示逐步結果
    const collections = card.getByTestId('bruno-suite-collection')
    assert.deepEqual(await collections.evaluateAll(rows => rows.map(row => row.getAttribute('data-suite-id'))), [String(login), String(checkout)])
    const failed = collections.nth(1)
    await failed.getByTestId('bruno-run-step').first().waitFor()
    const stepText = await failed.getByTestId('bruno-run-step').first().innerText()
    assert.match(stepText, /Create order/)
    assert.match(stepText, /500/)
    assert.match(await failed.getByTestId('bruno-suite-collection-counts').innerText(), /0 passed \/ 1 failed/)
    assert.equal(await collections.nth(0).getByTestId('bruno-run-step').count(), 0, '通過的 collection 預設收合')
    await collections.nth(0).getByTestId('bruno-suite-collection-toggle').click()
    await collections.nth(0).getByTestId('bruno-run-step').first().waitFor()
    assert.ok(!(await card.innerText()).includes('detail-secret-token'), '報告不顯示回應內容／擷取值')
    assert.equal(await failed.getByTestId('bruno-suite-collection-edit').getAttribute('href'), `/bruno-tests/${checkout}`)

    // 下載連結可用
    for (const format of ['json', 'csv', 'html']) {
      const href = await failed.getByTestId(`bruno-suite-download-${format}`).getAttribute('href')
      const response = await page.request.get(`${base}${href}`)
      assert.equal(response.status(), 200, `${format} download`)
      assert.ok(!(await response.text()).includes('detail-secret-token'))
    }
    await page.screenshot({ path: '.data/validation-logs/bruno-suite-detail-desktop.png', fullPage: true })

    // 切換到較早那次（全過）
    await card.getByTestId('bruno-suite-check').nth(1).click()
    await page.waitForFunction(() => document.querySelector('[data-testid="bruno-suite-check"]:nth-child(2)')?.getAttribute('aria-selected') === 'true')
    await card.getByTestId('bruno-suite-collection').first().getByTestId('bruno-run-step').first().waitFor()
    assert.match(await card.getByTestId('bruno-suite-collection').nth(1).getByTestId('bruno-suite-collection-counts').innerText(), /1 passed \/ 0 failed/)

    await page.setViewportSize({ width: 390, height: 844 })
    await card.scrollIntoViewIfNeeded()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `手機寬度不應橫向捲動（${overflow}px）`)
    await page.screenshot({ path: '.data/validation-logs/bruno-suite-detail-mobile.png', fullPage: true })

    // collection 深層頁：麵包屑回所屬監控
    await page.setViewportSize({ width: 1280, height: 1000 })
    await page.goto(`${base}/bruno-tests/${checkout}`)
    const owner = page.getByTestId('bruno-suite-owner')
    await owner.waitFor()
    assert.equal(await owner.getAttribute('href'), `/monitors/${monitorId}`, '麵包屑回所屬監控')
    assert.match(await owner.innerText(), /Detail suite/)
    await page.getByTestId('bruno-run-report').waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await new Promise<void>(resolve => fixture.close(() => resolve()))
    if (identity && scope) await cleanup([identity], [scope])
  }
})
