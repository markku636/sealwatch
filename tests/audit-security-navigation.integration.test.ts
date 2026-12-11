import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium, type Page} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

const AUDIT_LINK = 'Audit & Security'
const MODE_LABELS = ['Website audit', 'Security scan', 'Audit & security'] as const

async function waitForValue(page: Page, selector: string, expected: string) {
  for (let i = 0; i < 50; i++) {
    if (await page.locator(selector).inputValue() === expected) return
    await page.waitForTimeout(100)
  }
  assert.equal(await page.locator(selector).inputValue(), expected, `${selector} is prefilled`)
}

async function waitForClass(page: Page, selector: string, className: string) {
  for (let i = 0; i < 50; i++) {
    if ((await page.locator(selector).getAttribute('class') || '').split(/\s+/).includes(className)) return
    await page.waitForTimeout(100)
  }
  assert.fail(`${selector} carries ${className}`)
}

async function waitForInViewport(page: Page, selector: string) {
  for (let i = 0; i < 50; i++) {
    const box = await page.locator(selector).boundingBox()
    if (box && box.y >= -5 && box.y < 900) return
    await page.waitForTimeout(100)
  }
  assert.fail(`${selector} is scrolled into view`)
}

async function assertSecurityActive(page: Page, where: string) {
  const security = page.locator('aside nav a[data-testid="nav-security"]')
  await waitForClass(page, 'aside nav a[data-testid="nav-security"]', 'sidebar-link-active')
  assert.equal(await security.getAttribute('aria-current'), 'page', `Security carries aria-current on ${where}`)
  assert.ok(!((await page.locator('aside nav a:has-text("Monitors")').getAttribute('class') || '').split(/\s+/).includes('sidebar-link-active')), `Monitors is not active on ${where}`)
}

async function modeNav(page: Page) {
  const nav = page.getByRole('navigation', {name:'Audit and security modes'})
  await nav.waitFor()
  return nav
}

async function assertModeNav(page: Page, activeLabel: string) {
  const nav = await modeNav(page)
  for (const label of MODE_LABELS) {
    assert.equal(await nav.getByRole('link', {name:label, exact:true}).count(), 1, `mode nav has ${label}`)
  }
  const active = nav.locator('a[aria-current="page"]')
  assert.equal(await active.count(), 1, 'exactly one mode is active')
  assert.equal((await active.innerText()).trim(), activeLabel, `${activeLabel} is the active mode`)
}

test('audit and security share one navigation entry across desktop, mobile and deep links', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('audit-nav-owner')
    scope = await workspace(identity, 'Audit navigation')
    const context = await browser.newContext({viewport:{width:1280,height:900}})
    // tsx/esbuild keepNames injects __name() into serialized evaluate callbacks.
    await context.addInitScript('globalThis.__name = (fn) => fn')
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))

    const scanPosts: string[] = [], batchPosts: string[] = []
    page.on('request', request => {
      if (request.method() !== 'POST') return
      const path = new URL(request.url()).pathname
      if (path === '/api/v1/security-scan') scanPosts.push(request.url())
      if (path === '/api/v1/site-audit/batch' || path === '/api/v1/security-scan/batch') batchPosts.push(request.url())
    })

    // Desktop: the legacy pages are no longer standalone sidebar entries; audit/security pages light up "Security" (I1).
    await page.goto(`${base}/site-audit`)
    for (const label of ['Bruno Tests', 'Browser Flows', AUDIT_LINK]) {
      assert.equal(await page.locator('aside nav a').filter({hasText:label}).count(), 0, `sidebar has no ${label} entry`)
    }
    const securityNav = page.locator('aside nav a[data-testid="nav-security"]')
    assert.equal(await securityNav.count(), 1, 'sidebar has one Security entry')
    assert.equal((await securityNav.innerText()).trim(), 'Security')
    assert.equal(await securityNav.getAttribute('href'), '/security-scan')
    const sidebarOrder = (await page.locator('aside nav a').allInnerTexts()).map(text => text.trim())
    assert.equal(sidebarOrder.indexOf('Security'), sidebarOrder.indexOf('Groups') + 1, 'Security sits right after the monitors group')
    await assertSecurityActive(page, '/site-audit')
    assert.equal(await page.getByRole('link', {name:'Security Scan', exact:true}).count(), 0, 'no separate Security Scan nav link')
    await assertModeNav(page, 'Website audit')
    assert.ok((await page.locator('button[title="Ctrl/Cmd + Enter"]').innerText()).includes('Audit'), 'audit mode main CTA audits')

    // /security-scan is loaded directly with Security lit up as the single entry.
    await page.goto(`${base}/security-scan`)
    assert.equal(await page.locator('aside nav a').filter({hasText:AUDIT_LINK}).count(), 0, 'no Audit & Security entry on /security-scan')
    await assertSecurityActive(page, '/security-scan')
    assert.equal(await page.getByRole('link', {name:'Security Scan', exact:true}).count(), 0, 'still no separate Security Scan nav link')
    await assertModeNav(page, 'Security scan')

    // All old deep links still render (Monitors or Security lit up) without starting a batch.
    batchPosts.length = 0
    for (const path of ['/bruno-tests', '/browser-flows', '/site-audit', '/security-scan']) {
      const response = await page.goto(`${base}${path}`)
      assert.equal(response?.status(), 200, `${path} still renders`)
      if (path === '/site-audit' || path === '/security-scan') await assertSecurityActive(page, path)
      else await waitForClass(page, 'aside nav a:has-text("Monitors")', 'sidebar-link-active')
      for (const label of ['Bruno Tests', 'Browser Flows', AUDIT_LINK]) {
        assert.equal(await page.locator('aside nav a').filter({hasText:label}).count(), 0, `no ${label} sidebar entry on ${path}`)
      }
    }
    assert.deepEqual(batchPosts, [], 'legacy deep links do not run a batch automatically')

    // /monitors/groups keeps its own nav entry active.
    await page.goto(`${base}/monitors/groups`)
    await waitForClass(page, 'aside nav a:has-text("Groups")', 'sidebar-link-active')
    assert.ok(!((await page.locator('aside nav a:has-text("Monitors")').getAttribute('class') || '').split(/\s+/).includes('sidebar-link-active')), 'Monitors is not active on /monitors/groups')

    // Mobile: no standalone legacy entries; the collapsed menu still closes after navigation.
    await page.setViewportSize({width:390,height:844})
    await page.goto(`${base}/dashboard`)
    const mobileMonitors = page.locator('header a.mobile-nav-link').filter({hasText:'Monitors'})
    // Hydration may not have attached the menu toggle yet; retry the click.
    for (let i = 0; i < 10 && !(await mobileMonitors.count()); i++) {
      await page.getByRole('button', {name:'Open navigation'}).click().catch(() => {})
      await page.waitForTimeout(300)
    }
    await mobileMonitors.waitFor()
    for (const label of ['Bruno Tests', 'Browser Flows', AUDIT_LINK, 'Security Scan']) {
      assert.equal(await page.locator('header a.mobile-nav-link').filter({hasText:label}).count(), 0, `mobile nav has no ${label} entry`)
    }
    assert.equal(await mobileMonitors.count(), 1, 'mobile nav has one Monitors entry')
    const mobileSecurity = page.locator('header a.mobile-nav-link').filter({hasText:/^\s*Security\s*$/})
    assert.equal(await mobileSecurity.count(), 1, 'mobile nav has one Security entry')
    assert.equal(await mobileSecurity.getAttribute('href'), '/security-scan')
    assert.equal(await mobileMonitors.getAttribute('href'), '/monitors', 'mobile entry targets /monitors')
    await mobileMonitors.click()
    await page.waitForURL('**/monitors')
    assert.equal(await page.locator('header a.mobile-nav-link').count(), 0, 'mobile nav closes after navigation')

    // Deep link with a prefill must not auto-submit a scan.
    await page.setViewportSize({width:1280,height:900})
    scanPosts.length = 0
    await page.goto(`${base}/security-scan?urls=${encodeURIComponent('https://example.com')}`)
    await waitForValue(page, 'textarea[aria-label="URLs to scan"]', 'https://example.com')
    await assertSecurityActive(page, '/security-scan?urls=…')
    await assertModeNav(page, 'Security scan')
    await page.waitForTimeout(500)
    assert.deepEqual(scanPosts, [], 'direct load does not POST a security scan')

    // combined=1 scrolls to the combined section but does not start a batch.
    batchPosts.length = 0
    await page.goto(`${base}/site-audit?urls=${encodeURIComponent('https://example.com')}&combined=1`)
    await waitForValue(page, 'textarea[aria-label="URLs to audit"]', 'https://example.com')
    await assertModeNav(page, 'Audit & security')
    assert.ok((await page.locator('button[title="Ctrl/Cmd + Enter"]').innerText()).includes('Run audit & security'), 'combined mode main CTA runs both')
    await page.locator('#combined-audit').waitFor({state:'visible'})
    await waitForInViewport(page, '#combined-audit')
    await page.waitForTimeout(500)
    assert.deepEqual(batchPosts, [], 'combined deep link does not run a batch automatically')

    // Mode links keep the shared urls query (including encoded newlines) across pages.
    const shared = 'https://example.com\nhttps://example.org'
    await page.goto(`${base}/site-audit?urls=${encodeURIComponent(shared)}`)
    const nav = await modeNav(page)
    for (const label of MODE_LABELS) {
      const href = await nav.getByRole('link', {name:label, exact:true}).getAttribute('href') || ''
      const carried = new URL(href, base).searchParams.get('urls') || ''
      assert.equal(carried, shared, `${label} href preserves the urls query`)
    }
    assert.ok(!((await nav.getByRole('link', {name:'Website audit', exact:true}).getAttribute('href') || '').includes('combined')), 'Website audit href drops combined')
    assert.ok((await nav.getByRole('link', {name:'Audit & security', exact:true}).getAttribute('href') || '').includes('combined=1'), 'Audit & security href carries combined=1')

    // Unrelated navigation remains intact.
    await page.goto(`${base}/status-pages`)
    await page.getByRole('heading', {name:'Status Pages', exact:true}).first().waitFor()
    assert.equal(await page.locator('aside nav a').filter({hasText:'Status Pages'}).count(), 1, 'Status Pages nav entry remains')

    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

// I1：「看不到報告」——歷史下拉要翻完所有頁、排除沒開安全掃描的合併監控；監控列表的進階工具拆成三個連結。
test('security scan history lists monitors beyond the first page and the monitors page links each tool separately', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('security-history-owner')
    scope = await workspace(identity, 'Security history paging')
    // 150 個一般監控先佔掉前面的 id，安全監控排在最後（舊版只拿第一頁 100 筆，會漏掉它）
    await prisma.monitor.createMany({data:Array.from({length:150}, (_, i) => ({
      name:`Filler ${String(i).padStart(3,'0')}`, type:'http', url:'https://filler.example/', active:false,
      workspaceId:scope!.workspaceId, environmentId:scope!.environmentId, userId:identity!.id,
    }))})
    const auditOnly = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {
      name:'Audit only WSA', type:'website-security-audit', url:'https://audit-only.example/', active:false,
      body:JSON.stringify({audit:{minScore:60}, security:{enabled:false}}),
    }))).data
    const wsa = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {
      name:'Late security monitor', type:'website-security-audit', url:'https://late.example/', active:false,
      body:JSON.stringify({audit:{enabled:false}, security:{minScore:60}}),
    }))).data
    assert.ok(wsa.id > auditOnly.id)
    const finding = (rule: string, severity: string) => ({key:rule, rule, title:rule, severity, category:'headers', detail:'', recommendation:'', location:{url:'https://late.example/'}, evidence:{}, cwe:[], refs:[], tags:[]})
    const securityReport = (findings: any[], score: number, grade: string) => ({url:'https://late.example/', finalUrl:'https://late.example/', host:'late.example', profile:'passive', checkedAt:new Date().toISOString(), durationMs:100,
      score, grade, riskLevel:'medium', findings, fingerprint:{status:200,title:null,server:null,technologies:[],finalUrl:'https://late.example/',redirects:0}, warnings:[], limits:{maxProbes:6,probesUsed:0,maxFindings:100}})
    await prisma.visualCheckArtifact.create({data:{monitorId:wsa.id, viewportLabel:'security-report', checkedAt:new Date(Date.now() - 3600_000), status:1, metrics:securityReport([finding('headers.csp.missing','medium')], 74, 'C')}})
    await prisma.visualCheckArtifact.create({data:{monitorId:wsa.id, viewportLabel:'security-report', checkedAt:new Date(), status:1, metrics:securityReport([], 92, 'A')}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addInitScript('globalThis.__name = (fn) => fn')
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))

    await page.goto(`${base}/security-scan`)
    const picker = page.locator('select[aria-label="Security scan monitor"]')
    await picker.waitFor()
    for (let i = 0; i < 50 && !(await picker.locator(`option[value="${wsa.id}"]`).count()); i++) await page.waitForTimeout(100)
    const optionValues = await picker.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value))
    assert.ok(optionValues.includes(String(wsa.id)), 'monitor beyond the first 100 is listed')
    assert.ok(!optionValues.includes(String(auditOnly.id)), 'WSA monitor with security disabled is excluded')
    await picker.selectOption(String(wsa.id))
    const rows = page.locator('[data-testid="security-history-table"] tbody tr')
    for (let i = 0; i < 50 && await rows.count() !== 2; i++) await page.waitForTimeout(100)
    assert.equal(await rows.count(), 2, 'both stored reports appear in the history table')
    await page.locator('.card').filter({has:page.locator('[data-testid="security-history-table"]')}).screenshot({path:'.data/validation-logs/security-history-paged.png'})

    // 監控列表：進階工具是三個獨立連結
    await page.goto(`${base}/monitors`)
    const advanced = page.locator('section').filter({has:page.getByRole('heading', {name:'Advanced tools'})})
    await advanced.waitFor()
    const expected: Array<[string, string]> = [['Bulk website audit', '/site-audit'], ['Security scan', '/security-scan'], ['Two-site comparison', '/site-audit#site-compare']]
    for (const [label, href] of expected) {
      const link = advanced.getByRole('link', {name:label, exact:true})
      assert.equal(await link.count(), 1, `advanced tools has ${label}`)
      assert.equal(await link.getAttribute('href'), href, `${label} targets ${href}`)
    }
    assert.equal(await page.getByText('Bulk audit / Security / single Compare').count(), 0, 'the combined link is gone')
    // 兩站比較的錨點真的存在
    await advanced.getByRole('link', {name:'Two-site comparison', exact:true}).click()
    await page.waitForURL('**/site-audit#site-compare')
    await page.locator('#site-compare').waitFor({state:'visible'})
    await waitForInViewport(page, '#site-compare')

    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
