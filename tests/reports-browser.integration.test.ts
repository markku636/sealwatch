import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser report sorts columns, shows SLA summary and exports in displayed order', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('reports-ui-owner')
    scope = await workspace(identity, 'Reports UI')
    const good = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'AAA good',type:'http',url:'http://127.0.0.1:1/',active:true}))
    const bad = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'BBB bad',type:'http',url:'http://127.0.0.1:2/',active:true}))
    const since = new Date(Date.now() - 2 * 3600_000)
    // 排程器不能在測試期間真的檢查這兩個監控（會多一筆 DOWN 心跳，24h 可用率就不是 100%）
    await prisma.monitor.updateMany({where:{id:{in:[good.data.id, bad.data.id]}}, data:{nextCheckAt:new Date(Date.now() + 86_400_000)}})
    await prisma.heartbeat.deleteMany({where:{monitorId:{in:[good.data.id, bad.data.id]}}})
    await prisma.heartbeat.createMany({data:[
      {monitorId:good.data.id, status:1, time:since, coverageSeconds:7200, ping:5},
      {monitorId:bad.data.id, status:0, time:since, coverageSeconds:7200, ping:5},
      {monitorId:good.data.id, status:0, time:new Date(Date.now() - 48 * 3600_000), coverageSeconds:3600, ping:5},
    ]})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports`)

    const summary = page.getByLabel('Report summary')
    await summary.waitFor()
    assert.match(await summary.innerText(), /2\s+\S+/)
    assert.match(await summary.innerText(), /99%:\s*2/)

    const period24 = page.getByRole('button', {name:/Last 24 hours|最近 24 小時/})
    const period30 = page.getByRole('button', {name:/Last 30 days|最近 30 天/})
    assert.equal(await period30.getAttribute('aria-pressed'), 'true', 'the default period is pressed')
    assert.equal(await period24.getAttribute('aria-pressed'), 'false')
    await period24.focus()
    await period24.press('Enter')
    await page.waitForFunction(() => location.search.includes('period=24h'))
    assert.equal(await period24.getAttribute('aria-pressed'), 'true', 'the selected period becomes pressed')
    assert.equal(await period30.getAttribute('aria-pressed'), 'false')
    await period30.click()
    await page.waitForFunction(() => !location.search.includes('period='))

    const rows = page.locator('table tbody tr.hover-row')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 2)
    const tableViewport = page.getByLabel('Report table viewport')
    assert.equal(await tableViewport.evaluate(el => getComputedStyle(el).overflowY), 'auto')
    assert.equal(await page.locator('table thead th').first().evaluate(el => getComputedStyle(el).position), 'sticky')
    assert.equal(await rows.first().locator('td').first().evaluate(el => getComputedStyle(el).position), 'sticky')
    await tableViewport.evaluate(el => { el.scrollTop = 300 })
    assert.ok(await page.locator('table thead th').first().isVisible(), 'header stays visible while scrolling')
    await page.setViewportSize({width:390,height:700})
    await tableViewport.evaluate(el => { el.scrollLeft = 400 })
    const cellBox = await rows.first().locator('td').first().boundingBox()
    const viewportBox = await tableViewport.boundingBox()
    assert.ok(cellBox && viewportBox && cellBox.x >= viewportBox.x - 1, 'monitor column stays pinned on narrow screens')
    await page.setViewportSize({width:1280,height:900})
    assert.match(await rows.first().innerText(), /BBB bad/, 'worst-first is the default')
    assert.equal(await page.locator('th[aria-sort="ascending"]').count(), 1)

    await page.locator('th[aria-sort] button').nth(2).click()
    assert.match(await rows.first().innerText(), /AAA good/, 'clicking the header reverses the order')
    assert.equal(await page.locator('th[aria-sort="descending"]').count(), 1)

    await page.getByLabel('Compare with period').selectOption('24h')
    await page.waitForFunction(() => document.querySelectorAll('table thead th').length === 13)
    const goodRow = rows.filter({hasText:'AAA good'})
    assert.match(await goodRow.innerText(), /-33\.33/, 'rolling 30d vs 24h delta is shown with a sign')
    assert.match(await goodRow.innerText(), /vs 100\.00%/, 'the compared uptime baseline is shown')
    assert.ok((await page.getByLabel('Report summary').innerText()).split('\n').filter(line => /:\s*1/.test(line)).length >= 1, 'trend summary appears')

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise
    const stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.ok(csv.indexOf('AAA good') < csv.indexOf('BBB bad'), 'CSV follows the displayed order')
    assert.match(csv, /Change/, 'CSV includes the comparison columns when enabled')

    await page.goto(`${base}/reports?q=AAA&period=24h&sort=uptimeValue&dir=desc`)
    await page.getByText('AAA good').first().waitFor()
    await page.getByRole('link', {name:/AAA good/}).click()
    const backToReport = page.getByRole('link', {name:/Back to report|返回報表/})
    assert.match(await backToReport.getAttribute('href') || '', /^\/reports\?/, 'detail knows where the drilldown started')
    await backToReport.click()
    await page.waitForURL(/[?&]q=AAA/)
    assert.match(page.url(), /period=24h/)
    assert.match(page.url(), /dir=desc/)

    const series1y: string[] = []
    page.on('request', request => { if (request.url().includes('/ping-series') && request.url().includes('period=1y')) series1y.push(request.url()) })
    await page.goto(`${base}/reports?period=1y`)
    await page.getByText('AAA good').first().waitFor()
    await page.getByRole('link', {name:/AAA good/}).click()
    assert.match(await page.locator('h3').filter({hasText:/Response Time/}).innerText(), /Last Year/, 'the detail chart inherits the report period')
    await page.waitForFunction(() => document.body.innerText.includes('Last Year'))
    assert.ok(series1y.length > 0, 'the chart requests the inherited 1y series')

    const chart7d = page.getByRole('button', {name:'7d'})
    assert.equal(await chart7d.getAttribute('aria-pressed'), 'false')
    await chart7d.click()
    await page.waitForFunction(() => location.search.includes('period=7d'))
    assert.equal(await chart7d.getAttribute('aria-pressed'), 'true', 'the selected chart period is pressed')
    assert.match(page.url(), /from=/, 'the report back-link query is preserved')
    assert.match(await page.locator('h3').filter({hasText:/Response Time/}).innerText(), /Last 7 Days/)
    const series7d: string[] = []
    page.on('request', request => { if (request.url().includes('/ping-series') && request.url().includes('period=7d')) series7d.push(request.url()) })
    await page.reload()
    await page.getByText('AAA good').first().waitFor()
    assert.match(await page.locator('h3').filter({hasText:/Response Time/}).innerText(), /Last 7 Days/, 'the chosen period survives reload')
    assert.ok(series7d.length > 0, 'the restored period requests the 7d series')
    await page.getByRole('button', {name:'24h'}).click()
    await page.waitForFunction(() => !new URLSearchParams(location.search).has('period'))
    assert.match(await page.locator('h3').filter({hasText:/Response Time/}).innerText(), /Last 24 Hours/, '24h is the default and is omitted from the URL')

    await page.goto(`${base}/reports?period=1y`)
    await page.waitForFunction(() => location.search.includes('period=1y'))
    await page.getByText('AAA good').first().waitFor()
    await page.getByRole('link', {name:/AAA good/}).click()
    await page.getByRole('link', {name:/Back to report|返回報表/}).click()
    await page.waitForFunction(() => new URLSearchParams(location.search).get('period') === '1y')

    await page.goto(`${base}/monitors/${good.data.id}?period=bogus`)
    await page.getByText('AAA good').first().waitFor()
    assert.match(await page.locator('h3').filter({hasText:/Response Time/}).innerText(), /Last 24 Hours/, 'invalid periods fall back to 24h')

    await page.goto(`${base}/monitors/${good.data.id}?from=${encodeURIComponent('https://evil.example')}`)
    await page.getByText('AAA good').first().waitFor()
    const backToDashboard = page.getByRole('link', {name:/Back to Dashboard|返回 Dashboard/})
    assert.match(await backToDashboard.getAttribute('href') || '', /\/dashboard$/, 'external from is rejected')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser clears an invisible delta sort when comparison is turned off', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-compare-sort')
    scope = await workspace(identity, 'Report compare sort')
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Sort good',type:'http',url:'http://127.0.0.1:1/',active:false}))
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Sort bad',type:'http',url:'http://127.0.0.1:2/',active:false}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports?compare=24h&sort=uptimeDelta&dir=desc`)
    await page.getByText('Sort good').first().waitFor()
    assert.equal(await page.locator('th[aria-sort="descending"]').count(), 1)

    await page.getByLabel('Compare with period').selectOption('none')
    await page.waitForFunction(() => !/(?:compare|sort|dir)=/.test(location.search))
    const uptimeHeader = page.locator('th[aria-sort]').filter({hasText:/Uptime|運作率/})
    assert.equal(await uptimeHeader.getAttribute('aria-sort'), 'ascending', 'the default uptime sort is restored')
    const rows = page.locator('table tbody tr.hover-row')
    assert.match((await rows.allInnerTexts()).join('\n'), /Sort bad[\s\S]*Sort good/)

    await page.goto(`${base}/reports?compare=none&sort=pingDelta`)
    await page.getByText('Sort good').first().waitFor()
    await page.waitForFunction(() => !/(?:sort|compare)=/.test(location.search))
    assert.equal(await uptimeHeader.getAttribute('aria-sort'), 'ascending', 'an invalid shared URL is normalized too')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser pages through every monitor for a 500-row report', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-paging-ui')
    scope = await workspace(identity, 'Report paging UI')
    for (let i = 1; i <= 201; i++) {
      await data(await request('/api/v1/monitors', 'POST', identity, scope, {
        name:`Page monitor ${String(i).padStart(3,'0')}`, type:'http', url:'http://127.0.0.1:1/', active:false,
      }))
    }

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = [], badResponses: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', response => {
      if (response.url().includes('/api/v1/monitors') && response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`)
    })
    await page.goto(`${base}/reports`)
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 100)
    await page.getByLabel('Report truncated').waitFor()
    assert.match(await page.getByLabel('Report truncated').innerText(), /200/, 'a capped report warns how many rows were loaded')
    await page.getByLabel('Report limit').selectOption('500')
    await page.waitForFunction(() => location.search.includes('limit=500'))
    assert.equal(await page.getByLabel('Report limit').inputValue(), '500', 'the selection survives URL sync')
    await page.reload()
    await page.waitForFunction(() => (document.querySelector('[aria-label="Report limit"]') as HTMLSelectElement)?.value === '500')
    assert.equal(await page.getByLabel('Report limit').inputValue(), '500', 'the selection survives reload')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 100)
    assert.equal(await page.getByLabel('Report truncated').count(), 0, 'no warning once every monitor is loaded')
    assert.deepEqual(badResponses, [], 'no 400 from an over-sized page limit')
    assert.match(await page.getByLabel('Report summary').innerText(), /201/, 'summary counts all loaded monitors')
    assert.match(await page.getByRole('button', {name:/CSV/}).innerText(), /\(201\)/, 'the CSV button shows the full filtered count, not the page size')

    const rows = page.locator('table tbody tr.hover-row')
    const pageInput = page.getByRole('spinbutton', {name:/Page number|頁碼/})
    const pageAnnouncement = page.getByLabel('Report pagination').getByRole('status')
    assert.match((await pageAnnouncement.innerText()).trim(), /\d+\s*\/\s*\d+/, 'the current page is announced')
    const nextPage = page.getByRole('button', {name:/Next page|下一頁/})
    const prevPage = page.getByRole('button', {name:/Previous page|上一頁/})
    const firstPage = page.getByRole('button', {name:/First page|第一頁/})
    const lastPage = page.getByRole('button', {name:/Last page|最後一頁/})
    assert.equal(await firstPage.isDisabled(), true, 'first page is disabled at the start')
    assert.equal(await prevPage.isDisabled(), true, 'previous page is disabled at the start')
    const viewport = page.getByLabel('Report table viewport')
    await viewport.evaluate(el => { el.scrollTop = el.scrollHeight })
    await page.waitForFunction(() => document.querySelector('[aria-label="Report table viewport"]')?.scrollTop > 0)
    await nextPage.click()
    await rows.filter({hasText:'Page monitor 200'}).waitFor()
    assert.equal(await rows.count(), 100, 'page 2 renders the next 100 rows')
    await page.waitForFunction(() => document.querySelector('[aria-label="Report table viewport"]')?.scrollTop === 0)
    assert.equal(await viewport.evaluate(el => el.scrollTop), 0, 'changing page returns to the table top')
    assert.match((await pageAnnouncement.innerText()).trim(), /\b2\s*\/\s*3\b/, 'the new page is announced')
    await lastPage.click()
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 1)
    assert.match(await rows.first().innerText(), /Page monitor 201/, 'the last row is on page 3')
    assert.equal(await nextPage.isDisabled(), true, 'next page is disabled at the end')
    await page.waitForURL(/page=3/)
    await page.reload()
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 1)
    assert.equal(await pageInput.inputValue(), '3', 'reload restores the page from the URL')
    await pageInput.fill('1')
    await pageInput.press('Enter')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 100)
    assert.equal(await pageInput.inputValue(), '1', 'Enter applies the typed page number')
    await pageInput.fill('3')
    await pageInput.press('Enter')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 1)
    await page.getByLabel('Search monitors').fill('monitor 201')
    await page.waitForTimeout(500)
    assert.match(await page.getByRole('button', {name:/CSV/}).innerText(), /\(1\)/, 'the CSV count follows the filter')
    assert.equal(await pageInput.inputValue(), '1', 'filtering resets the page number')
    await page.waitForURL(url => !url.searchParams.has('page'))
    assert.equal(await rows.count(), 1)
    await page.getByLabel('Search monitors').fill('')
    await page.waitForTimeout(500)
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 100)

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.equal(csv.trim().split('\n').length, 202, 'CSV covers every paged row once')
    assert.match(csv, /Page monitor 201/, 'the last page is included')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser keeps the current report snapshot visible while refreshing', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-refresh-snapshot')
    scope = await workspace(identity, 'Report refresh snapshot')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Refresh snapshot target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    await prisma.heartbeat.create({data:{monitorId:monitor.data.id, status:1, time:new Date(Date.now()-3600_000), coverageSeconds:60, ping:5}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    let delayBatch = false
    await page.route('**/api/v1/monitors/uptime-batch*', async route => {
      if (delayBatch) await new Promise(resolve => setTimeout(resolve, 1200))
      await route.continue()
    })
    await page.goto(`${base}/reports`)
    const rows = page.locator('table tbody tr.hover-row')
    await rows.filter({hasText:'Refresh snapshot target'}).waitFor()
    const timestamp = page.getByLabel('Report last updated'), before = await timestamp.innerText()
    const summary = page.getByLabel('Report summary')

    delayBatch = true
    await page.getByRole('button', {name:/Refresh|重新整理/}).click()
    await page.getByLabel('Report loading progress').waitFor()
    assert.equal(await rows.count(), 1, 'the old row stays visible during a refresh')
    assert.match(await page.getByLabel('Report rows count').innerText(), /1\s*\/\s*1/, 'the old count stays visible during a refresh')
    assert.match(await summary.innerText(), /1/, 'the summary stays visible during a refresh')
    assert.equal(await timestamp.innerText(), before, 'the snapshot timestamp is unchanged until success')
    await page.getByLabel('Report loading progress').waitFor({state:'hidden'})
    assert.notEqual(await timestamp.innerText(), before, 'a successful refresh moves the snapshot time')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser retries the response chart and ignores a stale period response', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-chart-race')
    scope = await workspace(identity, 'Report chart race')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Chart race target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const now = Date.now()
    await prisma.heartbeat.createMany({data:[
      {monitorId:monitor.data.id, status:1, time:new Date(now-2*3600_000), coverageSeconds:60, ping:7},
      {monitorId:monitor.data.id, status:1, time:new Date(now-10*86400_000), coverageSeconds:60, ping:22},
      {monitorId:monitor.data.id, status:1, time:new Date(now-200*86400_000), coverageSeconds:60, ping:111},
    ]})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    let fail7d = true, slow30d = true
    await page.route('**/ping-series*', async route => {
      const period = new URL(route.request().url()).searchParams.get('period')
      try {
        if (fail7d && period === '7d') { await route.fulfill({status:500, contentType:'application/json', body:'{}'}); return }
        if (slow30d && period === '30d') await new Promise(resolve => setTimeout(resolve, 1200))
        await route.continue()
      } catch { /* cancelled by a newer chart period */ }
    })
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.getByText('Chart race target').first().waitFor()
    await page.getByRole('button', {name:'7d'}).click()
    const chartAlert = page.getByRole('alert').last()
    await chartAlert.waitFor()
    fail7d = false
    await chartAlert.getByRole('button', {name:/Retry|重試/}).click()
    await page.getByRole('img', {name:'Response time chart'}).waitFor()
    assert.match(await page.locator('svg[aria-label="Response time chart"] circle title').first().textContent() || '', /ms/, 'a successful retry draws the chart')

    await page.getByRole('button', {name:'30d'}).click()
    await page.getByRole('button', {name:'1y'}).click()
    await page.locator('h3').filter({hasText:/Last Year/}).waitFor()
    await page.waitForTimeout(1500)
    const titles = await page.locator('svg[aria-label="Response time chart"] circle title').allTextContents()
    assert.ok(titles.some(text => text.includes('111')), 'the delayed 30d response does not overwrite the 1y series')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser ignores stale responses and supports cancelling and retrying a load', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-race-ui')
    scope = await workspace(identity, 'Report race UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Race target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const now = Date.now()
    await prisma.heartbeat.createMany({data:[
      {monitorId:monitor.data.id, status:1, time:new Date(now-2*3600_000), coverageSeconds:7200, ping:5},
      {monitorId:monitor.data.id, status:0, time:new Date(now-48*3600_000), coverageSeconds:3600, ping:5},
    ]})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    let delay30d = true, fail30d = false
    await page.route('**/api/v1/monitors/uptime-batch*', async route => {
      try {
        if (fail30d && route.request().url().includes('period=30d')) { await route.abort('failed'); return }
        if (delay30d && route.request().url().includes('period=30d')) await new Promise(resolve => setTimeout(resolve, 1200))
        await route.continue()
      } catch { /* the request was cancelled by a newer load */ }
    })
    const progress = page.getByLabel('Report loading progress')
    await page.goto(`${base}/reports`)
    await progress.waitFor()
    await page.waitForFunction(() => /\d+\/\d+/.test(document.querySelector('[aria-label="Report loading progress"]')?.textContent || ''))
    assert.match(await progress.innerText(), /\d+\/\d+/, 'progress shows how many batches are done')

    await page.getByRole('button', {name:/Last 24 hours|最近 24 小時/}).click()
    await page.waitForFunction(() => document.body.innerText.includes('100.00%'))
    await page.waitForTimeout(1600)
    const row = page.locator('table tbody tr.hover-row').filter({hasText:'Race target'})
    assert.match(await row.innerText(), /100\.00%/, 'the delayed 30d response must not overwrite the 24h view')
    assert.doesNotMatch(await row.innerText(), /66\.67%/)

    delay30d = true
    await page.getByRole('button', {name:/Last 30 days|最近 30 天/}).click()
    await progress.getByRole('button', {name:/Cancel|取消/}).click()
    await progress.waitFor({state:'hidden'})
    assert.match(await page.getByRole('alert').innerText(), /cancelled|取消/, 'cancelling reports why the table is stale')
    delay30d = false
    await page.getByRole('button', {name:/Retry|重試/}).click()
    await page.waitForFunction(() => document.body.innerText.includes('66.67%'))

    const timestamp = page.getByLabel('Report last updated')
    const before = await timestamp.innerText()
    assert.match(before, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/, 'UTC timestamp is shown')
    await prisma.heartbeat.create({data:{
      monitorId:monitor.data.id, status:0, time:new Date(), coverageSeconds:60, ping:5,
    }})
    await page.getByRole('button', {name:/Refresh|重新整理/}).click()
    await page.waitForFunction(() => {
      const row = document.querySelector('table tbody tr.hover-row')
      return !!row && row.textContent?.includes('1 / 3')
    })
    assert.notEqual(await timestamp.innerText(), before, 'refresh moves the snapshot time')
    assert.equal(await page.locator('button[aria-pressed="true"]').filter({hasText:/Last 30 days|最近 30 天/}).count(), 1, 'refresh keeps the selected period')

    await page.getByRole('button', {name:/Last 24 hours|最近 24 小時/}).click()
    await page.getByLabel('Report loading progress').waitFor({state:'hidden'})
    fail30d = true
    await page.getByRole('button', {name:/Last 30 days|最近 30 天/}).click()
    await page.getByRole('alert').waitFor()
    assert.equal(await page.locator('table tbody tr.hover-row').count(), 0, 'stale rows are dropped on a failed condition change')
    assert.equal(await page.getByLabel('Report last updated').count(), 0, 'stale snapshot time is dropped')
    assert.equal(await page.getByLabel('Report rows count').count(), 0, 'a failed load is not reported as zero rows')
    assert.equal(await page.getByRole('button', {name:/CSV/}).isDisabled(), true)
    assert.doesNotMatch(await page.getByRole('button', {name:/CSV/}).innerText(), /\(0\)/, 'a failed load is not shown as an exportable zero')
    assert.equal(await page.getByText(/No monitors to report yet|尚無可產生報表/).count(), 0)
    assert.equal(await page.getByText(/No events match these filters|沒有符合條件的事件/).count(), 0, 'a failed load is not reported as an empty filter result')
    fail30d = false
    await page.getByRole('button', {name:/Retry|重試/}).click()
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 1)
    assert.equal(await page.getByRole('alert').count(), 0)
    assert.match(await page.getByLabel('Report rows count').innerText(), /1\s*\/\s*1/, 'the real row count returns after retry')

    fail30d = true
    await page.getByRole('button', {name:/Refresh|重新整理/}).click()
    await page.getByRole('alert').waitFor()
    assert.equal(await page.locator('table tbody tr.hover-row').count(), 1, 'manual refresh failure keeps the snapshot')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
