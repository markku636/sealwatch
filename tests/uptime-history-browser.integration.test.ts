import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser shows a 90-day availability heatmap on monitor detail', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('uptime-history-ui')
    scope = await workspace(identity, 'Uptime history UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Heatmap target',type:'http',url:'http://127.0.0.1:1/',active:true}))
    const today = new Date()
    await prisma.heartbeat.create({data:{
      monitorId: monitor.data.id, status:0, time:new Date(today.getTime() - 3600_000),
      coverageSeconds:3600, ping:5,
    }})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitor.data.id}`)

    await page.getByText('Heatmap target').first().waitFor({timeout:10000})
    const cells = page.locator('.uptime-history [title^="20"]')
    await page.waitForFunction(() => document.querySelectorAll('.uptime-history [title^="20"]').length === 90)
    assert.equal(await cells.count(), 90, '90 daily cells are rendered')
    const outage = page.locator('.uptime-history [title*="0.00% uptime"]')
    assert.ok(await outage.count() >= 1, 'the down day is present')
    const outageClass = await outage.first().getAttribute('class') || ''
    assert.match(outageClass, /bg-red-500/, 'outage day uses the red SLA colour')
    assert.match(await page.locator('.uptime-history').innerText(), /Outage Days|停機天數/)
    const cards = page.locator('.uptime-history .grid.md\\:grid-cols-4 > div')
    assert.match(await cards.first().innerText(), /Days ≥99%|≥99% 天數/, 'the healthy card uses the ≥99% threshold')
    assert.doesNotMatch(await cards.first().innerText(), /Days 100%|100% 天數/)
    assert.equal(await cards.count(), 4, 'the summary has four categories including Unknown')
    const counts = await cards.evaluateAll(nodes => nodes.map(node => Number(node.querySelector('p')?.textContent?.trim() || 'NaN')))
    assert.ok(counts.every(Number.isFinite), 'all four counts are numeric')
    assert.equal(counts.reduce((sum, value) => sum + value, 0), 90, 'the categories cover the whole window')
    assert.ok(counts[3] >= 88, 'days without data are counted as unknown')
    const legend = page.locator('.uptime-history .flex.flex-wrap').filter({hasText:'99%'})
    assert.equal(await legend.locator('.w-3.h-3').count(), 5, 'the legend covers all five day classes')
    // 版面：一欄一週橫向排開 —— 90 天的熱圖寬大於高（以前是 7 欄 × 14 列的直條）
    const box = await page.locator('.uptime-history-grid').boundingBox()
    assert.ok(box && box.width > box.height * 1.5, `heatmap is landscape (${box?.width}×${box?.height})`)
    assert.ok(box && box.height < 280, 'heatmap stays compact')
    assert.equal(await page.getByTestId('uptime-history-range').getByRole('radio').count(), 4)
    await page.locator('.uptime-history').screenshot({path:'.data/validation-logs/uptime-history-desktop.png'})
    await page.getByTestId('uptime-history-range').getByRole('radio', {name:/30/}).click()
    await page.waitForFunction(() => document.querySelectorAll('.uptime-history [title^="20"]').length === 30)
    await page.getByTestId('uptime-history-range').getByRole('radio', {name:/90/}).click()
    await page.waitForFunction(() => document.querySelectorAll('.uptime-history [title^="20"]').length === 90)
    await page.setViewportSize({width:390,height:700})
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'the legend wraps on a narrow screen')
    await page.locator('.uptime-history').screenshot({path:'.data/validation-logs/uptime-history-mobile.png'})
    await page.setViewportSize({width:1280,height:900})
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser retries a failed availability heatmap without leaving the detail page', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('uptime-history-retry')
    scope = await workspace(identity, 'Uptime history retry')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Heatmap retry target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    await prisma.heartbeat.create({data:{monitorId:monitor.data.id, status:0, time:new Date(Date.now()-60_000), coverageSeconds:60, ping:5}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    let fail = true
    await page.route('**/uptime?*', async route => {
      if (fail) await route.fulfill({status:500, contentType:'application/json', body:'{}'})
      else await route.continue()
    })
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.getByText('Heatmap retry target').first().waitFor()
    const alert = page.getByRole('alert').last()
    await alert.waitFor()
    assert.match(page.url(), /\/monitors\/\d+$/, 'an uptime failure does not redirect to the dashboard')
    fail = false
    await alert.getByRole('button', {name:/Retry|重試/}).click()
    await page.waitForFunction(() => document.querySelectorAll('.uptime-history [title^="20"]').length === 90)
    assert.equal(await alert.count(), 0, 'a successful retry clears the error')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser builds a UTC heatmap across a DST boundary', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('uptime-history-dst')
    scope = await workspace(identity, 'Uptime history DST')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'DST target',type:'http',url:'http://127.0.0.1:1/',active:false}))

    const context = await browser.newContext({viewport:{width:1280,height:900}, timezoneId:'America/Los_Angeles'})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.clock.setFixedTime(new Date('2026-01-01T00:00:00.000Z'))
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.getByText('DST target').first().waitFor()
    const cells = page.locator('.uptime-history [title^="20"]')
    await page.waitForFunction(() => document.querySelectorAll('.uptime-history [title^="20"]').length === 90)
    const titles = await cells.evaluateAll(nodes => nodes.map(node => node.getAttribute('title') || ''))
    const dates = titles.map(title => title.slice(0, 10))
    assert.equal(new Set(dates).size, 90, 'each UTC day is unique across DST')
    assert.ok(dates.includes('2025-11-02'), 'the DST transition day is present')
    assert.ok(!dates.includes('2025-10-03'), 'the window starts after 2025-10-03')
    await page.locator('.uptime-history button[title^="2025-11-02"]').click()
    await page.getByText('2025-11-02 (UTC)').first().waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
