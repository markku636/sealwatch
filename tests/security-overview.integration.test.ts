import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium, type Page} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// I2：安全總覽 /security＋dashboard 安全卡＋GET /api/v1/monitors/summary?view=security
async function waitForCount(page: Page, selector: string, expected: number) {
  for (let i = 0; i < 50; i++) { if (await page.locator(selector).count() === expected) return; await page.waitForTimeout(100) }
  assert.equal(await page.locator(selector).count(), expected, `${selector} count`)
}

test('security overview lists grades, open high findings and stays inside the workspace', {timeout:150000}, async () => {
  let owner: Identity | undefined, viewer: Identity | undefined, other: Identity | undefined, scope: Scope | undefined, otherScope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    owner = await user('sec-overview-owner'); viewer = await user('sec-overview-viewer'); other = await user('sec-overview-other')
    scope = await workspace(owner, 'Security overview'); otherScope = await workspace(other, 'Security overview other')
    await data(await request(`/api/v1/workspaces/${scope.workspaceId}/members`, 'POST', owner, scope, {username:viewer.username, role:'viewer'}))

    const make = async (who: Identity, where: Scope, name: string, body: Record<string, unknown>) =>
      (await data(await request('/api/v1/monitors', 'POST', who, where, {name, type:'website-security-audit', url:`https://${name.toLowerCase().replace(/\W+/g, '-')}.example/?token=SECRET`, active:false, body:JSON.stringify(body)}))).data.id as number
    const alpha = await make(owner, scope, 'Alpha site', {audit:{enabled:false}, security:{minScore:80}})
    const charlie = await make(owner, scope, 'Charlie site', {security:{}})
    const foxtrot = await make(owner, scope, 'Foxtrot site', {security:{}})
    const auditOnly = await make(owner, scope, 'Audit only', {audit:{}, security:{enabled:false}})
    const foreign = await make(other, otherScope, 'Foreign site', {security:{}})

    const finding = (rule: string, severity: string) => ({key:rule, rule, title:rule, severity, category:'headers', detail:'', recommendation:'', location:{url:'https://x.example/'}, evidence:{}, cwe:[], refs:[], tags:[]})
    const report = (host: string, grade: string, score: number, riskLevel: string, findings: any[]) => ({url:`https://${host}/`, finalUrl:`https://${host}/`, host, profile:'passive', checkedAt:new Date().toISOString(), durationMs:100,
      score, grade, riskLevel, findings, fingerprint:{status:200,title:null,server:null,technologies:[],finalUrl:`https://${host}/`,redirects:0}, warnings:[], limits:{maxProbes:6,probesUsed:0,maxFindings:100}})
    const old = new Date(Date.now() - 2 * 86_400_000), recent = new Date()
    await prisma.visualCheckArtifact.createMany({data:[
      // Alpha：舊報告是 F，最新是 A —— 總覽只看最新一份
      {monitorId:alpha, viewportLabel:'security-report', checkedAt:old, status:1, metrics:report('alpha.example', 'F', 10, 'critical', [finding('x','critical')])},
      {monitorId:alpha, viewportLabel:'security-report', checkedAt:recent, status:1, metrics:report('alpha.example', 'A', 95, 'low', [finding('headers.coop','low')])},
      {monitorId:charlie, viewportLabel:'security-report', checkedAt:recent, status:1, metrics:report('charlie.example', 'C', 65, 'medium', [finding('headers.csp','medium')])},
      {monitorId:foxtrot, viewportLabel:'security-report', checkedAt:recent, status:1, metrics:report('foxtrot.example', 'F', 25, 'critical', [finding('tls.expired','critical'), finding('cookies.secure','high'), finding('headers.hsts','medium')])},
      {monitorId:foreign, viewportLabel:'security-report', checkedAt:recent, status:1, metrics:report('foreign.example', 'F', 5, 'critical', [finding('tls.expired','critical')])},
    ]})
    const state = (monitorId: number, where: Scope, key: string, severity: string, extra: Record<string, unknown> = {}) => ({workspaceId:where.workspaceId, environmentId:where.environmentId, monitorId,
      key, rule:key, category:'headers', severity, title:key, firstSeenAt:recent, lastSeenAt:recent, ...extra})
    await prisma.securityFindingState.createMany({data:[
      state(foxtrot, scope, 'tls.expired', 'critical'),
      state(foxtrot, scope, 'cookies.secure', 'high'),
      state(foxtrot, scope, 'headers.hsts', 'medium', {firstSeenAt:new Date(Date.now() - 30 * 86_400_000)}),
      // 已接受風險（未到期）與已解決的 high 不算未處理
      state(charlie, scope, 'accepted.high', 'high', {triage:'accepted', triageNote:'ok'}),
      state(charlie, scope, 'resolved.high', 'high', {resolvedAt:recent}),
      state(charlie, scope, 'expired-triage.medium', 'medium', {triage:'accepted', triageNote:'ok', triageExpiresAt:old}),
      state(foreign, otherScope, 'tls.expired', 'critical'),
    ]})

    // API：owner 與 viewer 都看得到；他人 workspace 看不到；只開健檢的監控不列入；只回 host
    const overview = (await data(await request('/api/v1/monitors/summary?view=security', 'GET', owner, scope))).data
    assert.deepEqual(overview.monitors.map((row: any) => row.id).sort((a: number, b: number) => a - b), [alpha, charlie, foxtrot])
    assert.ok(!overview.monitors.some((row: any) => row.id === auditOnly || row.id === foreign))
    assert.deepEqual(overview.totals.byGrade, {A:1, B:0, C:1, D:0, F:1})
    assert.equal(overview.totals.openHigh, 2)
    assert.equal(overview.totals.monitorsWithOpenHigh, 1)
    const fox = overview.monitors.find((row: any) => row.id === foxtrot)
    assert.deepEqual(fox.openBySeverity, {critical:1, high:1, medium:1, low:0, info:0})
    assert.equal(fox.newLast7d, 2)
    assert.equal(fox.host, 'foxtrot.example')
    assert.equal(overview.monitors.find((row: any) => row.id === alpha).minScore, 80)
    const charlieRow = overview.monitors.find((row: any) => row.id === charlie)
    assert.deepEqual(charlieRow.openBySeverity, {critical:0, high:0, medium:1, low:0, info:0}, 'accepted and resolved are not open; expired triage is')
    assert.ok(!JSON.stringify(overview).includes('SECRET'), 'no monitor URL or token leaks')
    const asViewer = (await data(await request('/api/v1/monitors/summary?view=security', 'GET', viewer, scope))).data
    assert.equal(asViewer.totals.monitors, 3, 'viewer can read the overview')
    const foreignView = (await data(await request('/api/v1/monitors/summary?view=security', 'GET', other, otherScope))).data
    assert.deepEqual(foreignView.monitors.map((row: any) => row.id), [foreign])
    assert.equal((await request('/api/v1/monitors/summary?view=bogus', 'GET', owner, scope)).status, 400)
    assert.equal((await request('/api/v1/monitors/summary?view=security', 'GET')).status, 401)
    // 不帶 view 仍是原本的狀態計數
    const counts = (await data(await request('/api/v1/monitors/summary', 'GET', owner, scope))).data
    assert.equal(counts.total, 4)

    // 頁面
    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addInitScript('globalThis.__name = (fn) => fn')
    await context.addCookies([...owner.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))

    await page.goto(`${base}/security`)
    await page.getByTestId('security-overview-table').waitFor()
    await waitForCount(page, '[data-testid=security-overview-row]', 3)
    assert.deepEqual(await page.getByTestId('security-overview-row').locator('td:first-child a').allInnerTexts(), ['Foxtrot site', 'Charlie site', 'Alpha site'], 'worst grade first')
    for (const [grade, count] of [['A','1'],['B','0'],['C','1'],['D','0'],['F','1']]) {
      assert.equal((await page.getByTestId(`security-grade-count-${grade}`).getByTestId('security-grade-count').innerText()).trim(), count, `grade ${grade}`)
    }
    assert.equal((await page.getByTestId('security-overview-row').first().locator('a').first().getAttribute('href')), `/monitors/${foxtrot}#security`)
    // 2026-12-11：側欄沒有「安全」；總覽歸在「監控」底下（亮「監控」）
    assert.equal(await page.locator('aside nav a[data-testid="nav-security"]').count(), 0)
    assert.equal(await page.locator('aside nav a[data-testid="nav-monitors"]').getAttribute('aria-current'), 'page')
    await page.screenshot({path:'.data/validation-logs/security-overview.png', fullPage:true})

    await page.getByTestId('security-open-high-only').check()
    await waitForCount(page, '[data-testid=security-overview-row]', 1)
    assert.equal(await page.getByTestId('security-overview-row').getAttribute('data-monitor-id'), String(foxtrot))
    await page.waitForURL(/openHigh=1/)
    await page.getByTestId('security-sort').selectOption('name')
    await page.waitForURL(/sort=name/)
    await page.getByTestId('security-open-high-only').uncheck()
    await waitForCount(page, '[data-testid=security-overview-row]', 3)
    assert.deepEqual(await page.getByTestId('security-overview-row').locator('td:first-child a').allInnerTexts(), ['Alpha site', 'Charlie site', 'Foxtrot site'])

    // /security-scan 有返回總覽的連結
    await page.goto(`${base}/security-scan`)
    assert.equal(await page.getByTestId('back-to-security-overview').getAttribute('href'), '/security')

    // dashboard 安全卡：數字與總覽一致
    await page.goto(`${base}/dashboard`)
    const card = page.getByTestId('dashboard-security-card')
    await card.waitFor()
    for (const [grade, count] of [['A','1'],['C','1'],['F','1']]) {
      assert.equal((await card.getByTestId(`security-grade-count-${grade}`).getByTestId('security-grade-count').innerText()).trim(), count)
    }
    assert.match(await card.getByTestId('dashboard-security-open-high').innerText(), /^2 /)
    assert.equal(await card.getByTestId('dashboard-security-open-high').getAttribute('href'), '/security?openHigh=1')
    assert.equal(await card.getByTestId('security-view-all').getAttribute('href'), '/security')

    // 手機 390px：不出現水平捲動
    await page.setViewportSize({width:390, height:844})
    await page.goto(`${base}/security`)
    await waitForCount(page, '[data-testid=security-overview-row]', 3)
    const cards = page.locator('[data-testid=security-overview-card]')
    assert.equal(await cards.count(), 3, 'phone layout lists every monitor as a card')
    assert.ok(await cards.first().isVisible(), 'cards are visible on a phone')
    assert.equal(await page.getByTestId('security-overview-table').isVisible(), false, 'the wide table is hidden on a phone')
    assert.match(await cards.first().innerText(), /Foxtrot site[\s\S]*F[\s\S]*Critical 1/)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    assert.ok(overflow <= 0, `no horizontal page scroll at 390px (overflow ${overflow}px)`)
    await page.screenshot({path:'.data/validation-logs/security-overview-390.png', fullPage:true})
    await page.goto(`${base}/dashboard`)
    await page.getByTestId('dashboard-security-card').waitFor()
    const dashOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    assert.ok(dashOverflow <= 0, `dashboard does not scroll sideways at 390px (overflow ${dashOverflow}px)`)

    // 空狀態：沒有安全監控的 workspace
    const emptyContext = await browser.newContext({viewport:{width:1280,height:900}})
    await emptyContext.addCookies([...other.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} })])
    await emptyContext.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const emptyScope = await workspace(other, 'Security overview empty')
    await emptyContext.addCookies([{name:'workspace_id',value:String(emptyScope.workspaceId),url:base}, {name:'environment_id',value:String(emptyScope.environmentId),url:base}])
    const emptyPage = await emptyContext.newPage()
    emptyPage.on('pageerror', error => errors.push(error.message))
    await emptyPage.goto(`${base}/security`)
    await emptyPage.getByTestId('security-overview-empty').waitFor()
    assert.equal(await emptyPage.getByRole('link', {name:'Create a Website Security audit monitor'}).getAttribute('href'), '/monitors/add?type=security-scan')
    assert.equal(await emptyPage.getByTestId('security-overview-empty').getByRole('link', {name:'Scan now'}).getAttribute('href'), '/security-scan')
    await emptyContext.close()
    await prisma.workspace.deleteMany({where:{id:emptyScope.workspaceId}}).catch(() => {})

    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup([owner, viewer, other].filter(Boolean) as Identity[], [scope, otherScope].filter(Boolean) as Scope[])
  }
})
