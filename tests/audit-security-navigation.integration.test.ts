import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium, type Page} from 'playwright'
import {base,user,workspace,cleanup,type Identity,type Scope} from './helpers/http'

const AUDIT_LINK = 'Audit & Security'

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

    // Desktop: exactly one sidebar entry, no separate Security Scan nav link.
    await page.goto(`${base}/site-audit`)
    const sidebarAudit = page.locator('aside nav a').filter({hasText:AUDIT_LINK})
    assert.equal(await sidebarAudit.count(), 1, 'sidebar has one Audit & Security entry')
    assert.equal(await sidebarAudit.getAttribute('href'), '/site-audit', 'the entry still targets /site-audit')
    await waitForClass(page, 'aside nav a:has-text("Audit & Security")', 'sidebar-link-active')
    assert.equal(await page.getByRole('link', {name:'Security Scan', exact:true}).count(), 0, 'no separate Security Scan nav link')

    // The same entry stays active when /security-scan is loaded directly.
    await page.goto(`${base}/security-scan`)
    assert.equal(await page.locator('aside nav a').filter({hasText:AUDIT_LINK}).count(), 1, 'single entry on /security-scan')
    await waitForClass(page, 'aside nav a:has-text("Audit & Security")', 'sidebar-link-active')
    assert.equal(await page.getByRole('link', {name:'Security Scan', exact:true}).count(), 0, 'still no separate Security Scan nav link')

    // Mobile: one entry in the collapsed menu; clicking it collapses the menu again.
    await page.setViewportSize({width:390,height:844})
    await page.goto(`${base}/dashboard`)
    await page.getByRole('button', {name:'Open navigation'}).click()
    const mobileAudit = page.locator('header a.mobile-nav-link').filter({hasText:AUDIT_LINK})
    await mobileAudit.waitFor()
    assert.equal(await page.locator('header a.mobile-nav-link').filter({hasText:'Security Scan'}).count(), 0, 'mobile nav has no separate Security Scan entry')
    assert.equal(await mobileAudit.count(), 1, 'mobile nav has one Audit & Security entry')
    assert.equal(await mobileAudit.getAttribute('href'), '/site-audit', 'mobile entry targets /site-audit')
    await mobileAudit.click()
    await page.waitForURL('**/site-audit')
    assert.equal(await page.locator('header a.mobile-nav-link').count(), 0, 'mobile nav closes after navigation')

    // Deep link with a prefill must not auto-submit a scan.
    await page.setViewportSize({width:1280,height:900})
    scanPosts.length = 0
    await page.goto(`${base}/security-scan?urls=${encodeURIComponent('https://example.com')}`)
    await waitForValue(page, 'textarea[aria-label="URLs to scan"]', 'https://example.com')
    await waitForClass(page, 'aside nav a:has-text("Audit & Security")', 'sidebar-link-active')
    await page.waitForTimeout(500)
    assert.deepEqual(scanPosts, [], 'direct load does not POST a security scan')

    // combined=1 scrolls to the combined section but does not start a batch.
    batchPosts.length = 0
    await page.goto(`${base}/site-audit?urls=${encodeURIComponent('https://example.com')}&combined=1`)
    await waitForValue(page, 'textarea[aria-label="URLs to audit"]', 'https://example.com')
    await page.locator('#combined-audit').waitFor({state:'visible'})
    await waitForInViewport(page, '#combined-audit')
    await page.waitForTimeout(500)
    assert.deepEqual(batchPosts, [], 'combined deep link does not run a batch automatically')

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
