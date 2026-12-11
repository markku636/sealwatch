import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdirSync } from 'node:fs'
import { chromium, type Browser, type Page } from 'playwright'
import { base, workspace, cleanup, request, data, prisma, type Identity, type Scope } from './helpers/http'
import { demoUser, seedReadmeOrganization, seedReadmeWorkspace } from './helpers/readme-fixtures'
import { MOCK_REPORT } from './helpers/security-scan-shots'

/** 網站比較用的固定報告：example.com 是自家站（較差），example.org 是比較對象 */
function compareReport(target: string, isAudit: boolean): Record<string, unknown> {
  const mine = target.includes('example.com')
  if (!isAudit) return { ok: true, data: { url: target, score: mine ? 68 : 94, grade: mine ? 'C' : 'A', riskLevel: mine ? 'high' : 'low', warnings: [],
    findings: mine ? [{ category: 'cookies', severity: 'high' }, { category: 'headers', severity: 'medium' }, { category: 'dns', severity: 'low' }] : [{ category: 'headers', severity: 'low' }],
    fingerprint: { status: 200, title: null, server: mine ? 'nginx/1.24.0' : 'cloudflare', technologies: mine ? ['nginx', 'Nuxt'] : ['Next.js', 'React'], finalUrl: target, redirects: mine ? 1 : 0 } } }
  return { ok: true, data: { url: target, finalUrl: target, checkedAt: new Date().toISOString(), durationMs: mine ? 1240 : 610, score: mine ? 78 : 93, grade: mine ? 'C' : 'A', redirectChain: mine ? ['http://www.example.com/'] : [],
    checks: [{ id: 'tls', label: 'TLS certificate', status: 'pass', summary: 'valid' }, { id: 'headers', label: 'Security headers', status: mine ? 'warn' : 'pass', summary: mine ? '3/6' : '6/6' }],
    seo: { titleLength: mine ? 14 : 52, descriptionLength: mine ? null : 128, canonical: mine ? null : target, openGraph: { title: true, description: !mine, image: !mine }, twitterCard: null,
      jsonLdTypes: mine ? [] : ['Organization'], h1Count: 1, hreflangCount: 0, imagesMissingAlt: mine ? 4 : 0, imageCount: 9, robots: { noindex: false, nofollow: false } },
    insights: { categories: { performance: { score: mine ? 61 : 90 }, seo: { score: mine ? 76 : 92 }, security: { score: mine ? 70 : 95 }, bestPractices: { score: 95 } }, issues: [] },
    composition: { htmlBytes: mine ? 48_000 : 22_000, scripts: mine ? 12 : 5, inlineScripts: 2, stylesheets: 3, images: 9, iframes: 0, fonts: 2, renderBlocking: mine ? 3 : 0,
      thirdPartyHosts: mine ? ['www.googletagmanager.com', 'connect.facebook.net', 'static.hotjar.com'] : ['cdn.example-cdn.net'] } } }
}

// 重新產生 README 的截圖（docs/screenshots/*.png）：1280 寬、亮色、英文介面、示範資料。
// 預設略過；要更新截圖時：
//   README_SCREENSHOTS=1 TEST_PG_ADMIN_URL=postgresql://<admin>@127.0.0.1:<port>/postgres \
//     node scripts/test-integration.mjs tests/readme-screenshots.integration.test.ts
const enabled = process.env.README_SCREENSHOTS === '1'
const OUT = 'docs/screenshots'

async function shot(page: Page, name: string, maxHeight = 1100): Promise<void> {
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(500)
  // 視窗拉到截圖高度再截（側欄是 100vh，用 fullPage 截長頁會在視窗底下斷掉）
  const height = Math.min(maxHeight, await page.evaluate(() => document.documentElement.scrollHeight))
  await page.setViewportSize({ width: 1280, height })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${OUT}/${name}.png` })
}

async function open(browser: Browser, identity: Identity, scope: Scope, path: string, errors: string[]): Promise<Page> {
  // 瀏覽器語系固定 en-US：報告上的日期用瀏覽器格式，主機是 zh_TW 時會出現「上午」
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', timezoneId: 'UTC' })
  await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return { name: part.slice(0, i), value: part.slice(i + 1), url: base } }),
    { name: 'workspace_id', value: String(scope.workspaceId), url: base }, { name: 'environment_id', value: String(scope.environmentId), url: base },
    { name: 'nuxt-color-mode', value: 'light', url: base }])
  await context.route('**/*', route => ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(`${path}: ${error.message}`))
  await page.goto(`${base}${path}`, { waitUntil: 'networkidle' })
  return page
}

/** 本機假服務：Bruno 測試套件真的跑兩次檢查（第二次讓 /orders 失敗），報告由 worker 實際產生 */
async function brunoSuite(identity: Identity, scope: Scope): Promise<{ monitorId: number; close: () => Promise<void> }> {
  let failing = false
  const fixture = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/login') return res.end(JSON.stringify({ token: 'demo-session' }))
    if (req.url === '/me') return res.end(JSON.stringify({ id: 42, name: 'Demo user' }))
    if (req.url === '/cart') return res.end(JSON.stringify({ id: 'cart-1' }))
    if (req.url === '/orders') { res.statusCode = failing ? 500 : 201; return res.end('{}') }
    if (req.url === '/orders/1') return res.end(JSON.stringify({ id: 1, status: 'paid' }))
    res.statusCode = 404
    res.end('{}')
  })
  await new Promise<void>(resolve => fixture.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(fixture.address() as any).port}`
  const bru = (name: string, seq: number, method: string, path: string, status: number) =>
    `meta {\n  name: ${name}\n  type: http\n  seq: ${seq}\n}\n\n${method} {\n  url: ${origin}${path}\n  body: none\n  auth: none\n}\n\nassert {\n  res.status: eq ${status}\n}\n`
  const suite = async (name: string, files: Array<{ path: string; content: string }>): Promise<number> => {
    const body = { collectionId: 'readme-suites', name, files: [{ path: 'bruno.json', content: JSON.stringify({ name, version: '1', type: 'collection' }) }, ...files] }
    const preview = await data(await request('/api/v1/bruno/tests/preview', 'POST', identity, scope, body))
    return (await data(await request('/api/v1/bruno/tests', 'POST', identity, scope, { ...body, digest: preview.digest }))).data.id as number
  }
  const login = await suite('Sign in', [
    { path: 'login.bru', content: bru('Sign in', 1, 'post', '/login', 200) },
    { path: 'me.bru', content: bru('Load profile', 2, 'get', '/me', 200) },
  ])
  const checkout = await suite('Checkout', [
    { path: 'cart.bru', content: bru('Create cart', 1, 'post', '/cart', 200) },
    { path: 'order.bru', content: bru('Place order', 2, 'post', '/orders', 201) },
    { path: 'order-get.bru', content: bru('Read order', 3, 'get', '/orders/1', 200) },
  ])
  const monitorId = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {
    name: 'Checkout journey', type: 'bruno-suite', active: false, interval: 900, body: JSON.stringify({ version: 1, suiteIds: [login, checkout], onFailure: 'continue' }),
  }))).data.id as number
  // 先補 30 天每 15 分鐘的歷史（幾次失敗），趨勢與可用率才像一個跑了一陣子的監控；最後兩次檢查由 worker 實際執行
  const now = Date.now()
  await prisma.heartbeat.createMany({ data: Array.from({ length: 2880 }, (_, i) => {
    const down = i === 300 || i === 301 || i === 1500
    return { monitorId, status: down ? 0 : 1, time: new Date(now - (i + 1) * 900_000), coverageSeconds: 900, ping: down ? null : 180 + ((i * 53) % 90), msg: down ? 'Checkout: 1 failed' : '2 collections passed', checkCode: down ? 'ASSERTIONS_FAILED' : 'OK' }
  }).reverse() })
  await data(await request(`/api/v1/monitors/${monitorId}/resume`, 'POST', identity, scope))
  assert.ok([200, 409].includes((await request(`/api/v1/monitors/${monitorId}/check-now`, 'POST', identity, scope)).status))
  const waitBeats = async (count: number): Promise<void> => {
    const deadline = Date.now() + 60000
    while ((await prisma.heartbeat.count({ where: { monitorId, time: { gt: new Date(now) } } })) < count) {
      if (Date.now() > deadline) throw new Error(`waiting for ${count} bruno-suite heartbeat(s)`)
      await new Promise(resolve => setTimeout(resolve, 250))
    }
  }
  await waitBeats(1)
  failing = true
  await data(await request(`/api/v1/monitors/${monitorId}/check-now`, 'POST', identity, scope))
  await waitBeats(2)
  await prisma.monitor.update({ where: { id: monitorId }, data: { nextCheckAt: new Date(Date.now() + 6 * 3600_000) } })
  return { monitorId, close: () => new Promise<void>(resolve => fixture.close(() => resolve())) }
}

test('README screenshots', { skip: !enabled && 'set README_SCREENSHOTS=1 to regenerate docs/screenshots', timeout: 300000 }, async () => {
  mkdirSync(OUT, { recursive: true })
  let identity: Identity | undefined, scope: Scope | undefined, suite: Awaited<ReturnType<typeof brunoSuite>> | undefined
  // 瀏覽器介面語言固定英文：日期欄位的「年/月/日」提示跟著主機語系走，不看 context 的 locale
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=en-US'],
    env: { ...process.env, LANG: 'en_US.UTF-8', LANGUAGE: 'en_US' } })
  const errors: string[] = []
  try {
    identity = await demoUser()
    scope = await workspace(identity, 'Example Inc.')
    const ids = await seedReadmeWorkspace(identity, scope)
    suite = await brunoSuite(identity, scope)

    let page = await open(browser, identity, scope, '/dashboard', errors)
    await page.getByText('Checkout API').first().waitFor()
    await shot(page, 'dashboard')
    await page.context().close()

    page = await open(browser, identity, scope, '/monitors', errors)
    await page.getByText('Company website security').first().waitFor()
    await shot(page, 'monitors')
    await page.context().close()

    page = await open(browser, identity, scope, `/monitors/${ids.http}`, errors)
    await page.getByTestId('monitor-detail-header').waitFor()
    await shot(page, 'monitor-detail', 1250)
    await page.context().close()

    page = await open(browser, identity, scope, `/monitors/${ids.wsa}`, errors)
    await page.getByTestId('security-finding').first().waitFor()
    await shot(page, 'monitor-security', 1900)
    await page.context().close()

    // 工具頁：掃描 API 攔下來回固定報告（示範網址不會真的被掃）
    page = await open(browser, identity, scope, '/security-scan', errors)
    await page.route('**/api/v1/security-scan', route => route.request().method() === 'POST'
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { ...MOCK_REPORT, checkedAt: new Date().toISOString(), url: 'https://www.example.com/', finalUrl: 'https://www.example.com/', host: 'www.example.com',
        fingerprint: { ...MOCK_REPORT.fingerprint, title: 'Example Inc.', finalUrl: 'https://www.example.com/' },
        findings: MOCK_REPORT.findings.map(item => ({ ...item, location: { url: 'https://www.example.com/' }, evidence: {} })) } }) })
      : route.continue())
    await page.locator('#scan-history').waitFor()
    await page.getByLabel(/Target URL/).first().fill('https://www.example.com/')
    await page.locator('button.btn-primary', { hasText: /Run scan/ }).first().click()
    await page.locator('.print-report-root').waitFor()
    await shot(page, 'security-scan', 1400)
    await page.context().close()

    // 新增監控：把原生下拉展開成清單，讓截圖看得到分組
    page = await open(browser, identity, scope, '/monitors/add', errors)
    const select = page.getByTestId('monitor-type-select')
    await select.waitFor()
    await select.evaluate(element => { const native = element.tagName === 'SELECT' ? element as HTMLSelectElement : element.querySelector('select')!; native.size = native.options.length + native.querySelectorAll('optgroup').length; native.style.height = 'auto'; native.style.maxHeight = 'none' })
    await shot(page, 'monitor-add', 1250)
    await page.context().close()

    page = await open(browser, identity, scope, `/monitors/${suite.monitorId}`, errors)
    await page.getByTestId('bruno-suite-runs').getByTestId('bruno-run-step').first().waitFor()
    await shot(page, 'bruno-suite', 1400)
    await page.context().close()

    page = await open(browser, identity, scope, '/status-pages', errors)
    await page.getByText('Developer API status').first().waitFor()
    await shot(page, 'status-pages', 900)
    await page.context().close()

    page = await open(browser, identity, scope, '/reports', errors)
    await page.getByText('Checkout API').first().waitFor()
    await shot(page, 'reports')
    await page.context().close()

    page = await open(browser, identity, scope, '/api-docs', errors)
    await page.locator('#swagger-ui .opblock').first().waitFor({ timeout: 30000 })
    await shot(page, 'api-docs', 1000)
    await page.context().close()

    // 第二批：分組、環境變數與金鑰、MCP、worker 節點、網站比較
    await seedReadmeOrganization(identity, scope, ids)

    page = await open(browser, identity, scope, '/monitors/groups', errors)
    await page.getByRole('button', { name: 'Expand Storefront' }).click()
    await page.getByRole('button', { name: 'Expand Checkout' }).click()
    await page.getByText('Checkout API').first().waitFor()
    await shot(page, 'monitor-groups', 1000)
    await page.context().close()

    page = await open(browser, identity, scope, '/settings/secrets', errors)
    await page.waitForFunction(() => Array.from(document.querySelectorAll('input')).some(input => input.value === 'baseUrl'))
    await shot(page, 'environment-variables', 1300)
    await page.getByRole('button', { name: 'API keys' }).first().click()
    await page.getByText('Grafana dashboard').first().waitFor()
    await shot(page, 'api-keys', 1300)
    await page.context().close()

    page = await open(browser, identity, scope, '/settings/mcp', errors)
    await page.locator('code', { hasText: 'monitor_overview' }).first().waitFor()
    await shot(page, 'mcp-settings', 1300)
    await page.context().close()

    // 節點頁：harness 只有一個 all-in-one 行程，改回一份示範叢集拓撲（2 個 API、4 個 worker，其中 1 個正在排空）
    page = await open(browser, identity, scope, '/settings/nodes', errors)
    await page.route('**/api/v1/nodes/runtime', async route => {
      const real = await (await route.fetch()).json()
      const at = (ms: number) => new Date(Date.now() - ms).toISOString()
      const pod = (instanceId: string, role: string, node: string, inflight: number, completed: number, state = 'running') => ({
        instanceId, role, state, draining: state === 'draining', host: instanceId, node, release: 'sealwatch-1.8.0', startedAt: at(6 * 3600_000), lastSeen: at(2000),
        inflight: role === 'api' ? 0 : inflight, concurrency: role === 'api' ? 0 : 32, effectiveConcurrency: role === 'api' || state !== 'running' ? 0 : 32,
        completed, failures: Math.round(completed / 400), leaseLost: 0, maxLagMs: 800, metrics: {} })
      const instances = [
        pod('sealwatch-api-7d9f8-2xk4p', 'api', 'node-a', 0, 0), pod('sealwatch-api-7d9f8-q8zr1', 'api', 'node-b', 0, 0),
        pod('sealwatch-worker-5c6b4-h2m9d', 'worker', 'node-a', 27, 18420), pod('sealwatch-worker-5c6b4-n7v3k', 'worker', 'node-b', 24, 17985),
        pod('sealwatch-worker-5c6b4-t4w8s', 'worker', 'node-c', 22, 9312), pod('sealwatch-worker-5c6b4-x1p6f', 'worker', 'node-c', 3, 15770, 'draining'),
      ]
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...real, data: { ...real.data, role: 'api', instances,
        summary: { api: 2, workers: 3, slots: 96, inflight: 73, stopped: 1, nodes: 3 }, queue: { scheduled: 1240, due: 18, oldestDueMs: 1400 }, outbox: { pending: 2, dead: 0 } } }) })
    })
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByText('sealwatch-worker-5c6b4-h2m9d').first().waitFor()
    await shot(page, 'worker-nodes', 1100)
    await page.context().close()

    // 網站比較：健檢與掃描 API 攔下來回固定報告；30 天可用率來自示範資料裡已在監控的 www.example.com
    page = await open(browser, identity, scope, '/site-audit', errors)
    await page.route(url => ['/api/v1/site-audit', '/api/v1/security-scan'].includes(url.pathname), route => {
      if (route.request().method() !== 'POST') return route.continue()
      const target = String(JSON.parse(route.request().postData() || '{}').url || '')
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(compareReport(target, route.request().url().endsWith('/site-audit'))) })
    })
    const compare = page.getByTestId('site-compare')
    await compare.waitFor()
    await page.waitForTimeout(500) // 等 hydration，避免填值事件在 Vue 接手前遺失
    await compare.getByRole('textbox', { name: /site 1/i }).fill('https://www.example.com/')
    await compare.getByRole('textbox', { name: /site 2/i }).fill('https://www.example.org/')
    await page.getByTestId('site-compare-run').click()
    await page.getByTestId('site-compare-table').waitFor()
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(400)
    const box = (await compare.boundingBox())!
    await page.screenshot({ path: `${OUT}/site-compare.png`, fullPage: true, clip: { x: box.x - 16, y: box.y - 16, width: box.width + 32, height: Math.min(1400, box.height + 32) } })
    await page.context().close()

    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await suite?.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
