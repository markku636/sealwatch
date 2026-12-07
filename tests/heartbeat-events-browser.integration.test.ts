import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser does not label a failed heartbeat load as pending', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heartbeat-status-retry')
    scope = await workspace(identity, 'Heartbeat status retry')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Status retry target',type:'http',url:'http://127.0.0.1:1/',active:true}))
    await prisma.heartbeat.create({data:{monitorId:monitor.data.id, status:0, time:new Date(Date.now()-60_000), coverageSeconds:60, ping:5, important:true, checkCode:'STATUS_CODE'}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    let delay = true, fail = false
    await page.route('**/heartbeats?limit=50*', async route => {
      if (fail) { await route.fulfill({status:500, contentType:'application/json', body:'{}'}); return }
      if (delay) await new Promise(resolve => setTimeout(resolve, 1200))
      await route.continue()
    })
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.getByText('Status retry target').first().waitFor()
    const bigStatus = page.locator('.text-5xl').first()
    assert.match(await bigStatus.innerText(), /LOADING/, 'an in-flight load is not reported as PENDING')
    await page.waitForFunction(() => document.querySelector('.text-5xl')?.textContent?.includes('DOWN'))
    assert.match(await bigStatus.innerText(), /DOWN/)

    await prisma.heartbeat.deleteMany({where:{monitorId:monitor.data.id}})
    fail = true
    await page.reload()
    await page.getByText('Status retry target').first().waitFor()
    const alert = page.getByRole('alert').last()
    await alert.waitFor()
    assert.match(await bigStatus.innerText(), /UNKNOWN/, 'a failed load is not reported as PENDING')
    fail = false
    await alert.getByRole('button', {name:/Retry|重試/}).click()
    await page.waitForTimeout(500)
    assert.doesNotMatch(await bigStatus.innerText(), /UNKNOWN/, 'a retry clears the unknown status')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser does not show a fake empty state while initial heartbeats load', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heartbeat-initial-loading')
    scope = await workspace(identity, 'Heartbeat initial loading')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Initial loading target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    await prisma.heartbeat.create({data:{monitorId:monitor.data.id, status:0, time:new Date(Date.now()-60_000), coverageSeconds:60, ping:5, important:true, checkCode:'SLOW_CODE'}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/heartbeats?limit=50*', async route => {
      await new Promise(resolve => setTimeout(resolve, 1200))
      await route.continue()
    })
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.getByText('Initial loading target').first().waitFor()
    assert.equal(await page.getByText(/No important events|無重要事件/).count(), 0, 'no fake event empty state during a slow load')
    assert.equal(await page.getByText(/No outage episodes|目前沒有停機事件/).count(), 0, 'no fake outage empty state during a slow load')
    assert.equal(await page.getByLabel('Heartbeat window summary').count(), 0, 'heartbeat summary is hidden until data arrives')
    assert.equal(await page.getByLabel('Event summary').count(), 0, 'event summary is hidden until data arrives')
    assert.doesNotMatch(await page.getByLabel('Outage episodes').innerText(), /事件數:\s*0/, 'outage summary is hidden until data arrives')
    assert.equal(await page.getByLabel('Filter events by status').count(), 0, 'filter toolbar is hidden until data arrives')
    assert.equal(await page.getByLabel('Search events').count(), 0, 'search toolbar is hidden until data arrives')
    await page.getByText('SLOW_CODE').first().waitFor()
    assert.equal(await page.getByLabel('Heartbeat window summary').count(), 1)
    assert.equal(await page.getByLabel('Event summary').count(), 1)
    assert.equal(await page.getByLabel('Filter events by status').count(), 1)
    assert.equal(await page.getByLabel('Search events').count(), 1)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser retries an initial heartbeat failure without leaving the detail page', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heartbeat-initial-retry')
    scope = await workspace(identity, 'Heartbeat initial retry')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Initial retry target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    await prisma.heartbeat.create({data:{monitorId:monitor.data.id, status:0, time:new Date(Date.now()-3600_000), coverageSeconds:60, ping:5, important:true, checkCode:'INITIAL_CODE'}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    let fail = true
    await page.route('**/heartbeats?limit=50*', async route => {
      if (fail) await route.fulfill({status:500, contentType:'application/json', body:'{}'})
      else await route.continue()
    })
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.getByText('Initial retry target').first().waitFor()
    const alert = page.getByRole('alert').last()
    await alert.waitFor()
    assert.equal(await page.getByText(/No important events|無重要事件/).count(), 0, 'a failed initial load is not reported as no events')
    assert.equal(await page.getByText(/No outage episodes|目前沒有停機事件/).count(), 0, 'a failed initial load is not reported as no outages')
    assert.equal(await page.getByLabel('Heartbeat window summary').count(), 0, 'no fake zero summary on failure')
    assert.equal(await page.getByLabel('Event summary').count(), 0, 'no fake zero event summary on failure')
    assert.equal(await page.getByLabel('Filter events by status').count(), 0, 'no fake toolbar on failure')
    assert.match(page.url(), /\/monitors\/\d+$/, 'a heartbeat failure does not redirect to the dashboard')
    fail = false
    await alert.getByRole('button', {name:/Retry|重試/}).click()
    await page.getByText('INITIAL_CODE').first().waitFor()
    assert.equal(await alert.count(), 0, 'a successful retry clears the error')
    assert.equal(await page.getByLabel('Filter events by status').count(), 1, 'the toolbar returns after a successful retry')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser surfaces and retries a failed older-heartbeat page', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heartbeat-page-retry')
    scope = await workspace(identity, 'Heartbeat page retry')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Page retry target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const now = Date.now()
    await prisma.heartbeat.createMany({data:Array.from({length:51}, (_, i) => ({
      monitorId:monitor.data.id, status:i === 50 ? 0 : 1, time:new Date(now-(i+1)*60_000),
      coverageSeconds:60, ping:5, important:i === 50, checkCode:i === 50 ? 'OLDER_CODE' : null,
    }))})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    let fail = true
    await page.route('**/heartbeats*', async route => {
      if (fail && new URL(route.request().url()).searchParams.has('cursor')) {
        await route.fulfill({status:500, contentType:'application/json', body:'{}'})
      } else await route.continue()
    })
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.getByText('Page retry target').first().waitFor()
    await page.getByRole('button', {name:/Load older heartbeats/}).waitFor()
    const alert = page.getByRole('alert').last()
    await page.getByRole('button', {name:/Load older heartbeats/}).click()
    await alert.waitFor()
    const rows = page.locator('table[aria-label="Important events table"] tbody tr')
    assert.ok(await rows.count() >= 1, 'the loaded events are kept after a failed page')
    fail = false
    await alert.getByRole('button', {name:/Retry|重試/}).click()
    await page.getByText('OLDER_CODE').first().waitFor()
    assert.equal(await alert.count(), 0, 'a successful retry clears the error')
    const codes = await page.locator('table[aria-label="Important events table"] tbody tr').evaluateAll(nodes => nodes.map(node => node.querySelectorAll('td')[4]?.textContent?.trim() || ''))
    assert.equal(codes.filter(code => code === 'OLDER_CODE').length, 1, 'older events are appended only once in the Check code column')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser searches important events and shows outage summary', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('event-filter-ui')
    scope = await workspace(identity, 'Event filter UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Events target',type:'http',url:'http://127.0.0.1:1/',active:true}))
    const now = Date.now()
    await prisma.heartbeat.createMany({data:[
      {monitorId:monitor.data.id, status:0, time:new Date(now-3600_000), checkCode:'CONNECTION_REFUSED', important:true},
      {monitorId:monitor.data.id, status:3, time:new Date(now-7200_000), important:true},
      {monitorId:monitor.data.id, status:1, time:new Date(now-10800_000), important:true},
    ]})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.getByText('Events target').first().waitFor()

    const summary = page.getByLabel('Event summary')
    assert.match(await summary.innerText(), /:\s*1/)
    assert.ok((await summary.innerText()).split('\n').filter(line => /:\s*1/.test(line)).length >= 2, 'outage and maintenance counts are both shown')

    const table = page.getByLabel('Important events table')
    const headers = (await table.locator('thead th').allInnerTexts()).map(text => text.trim())
    assert.equal(headers.length, 6, 'Check code and Trace columns are present')
    assert.match(headers[4]!, /Check code|檢查代碼/)
    assert.match(headers[5]!, /Trace|追蹤/)
    const rows = table.locator('tbody tr')
    assert.equal(await rows.count(), 3)
    const codes = await rows.evaluateAll(nodes => nodes.map(node => node.querySelectorAll('td')[4]?.textContent?.trim() || ''))
    assert.ok(codes.includes('CONNECTION_REFUSED'))
    assert.ok(codes.includes('—'), 'events without a code show a dash')
    await page.getByLabel('Filter events by status').selectOption('down')
    assert.equal(await rows.count(), 1, 'status filter narrows events')
    assert.match(await rows.first().innerText(), /CONNECTION_REFUSED|Check failed/)

    await page.getByLabel('Search events').fill('refused')
    await page.waitForTimeout(150)
    assert.equal(await rows.count(), 1, 'keyword keeps the matching event')
    await page.getByLabel('Search events').fill('no-such-code')
    const empty = page.getByText(/No events match these filters|沒有符合條件的事件/)
    await empty.waitFor()
    await empty.locator('..').getByRole('button', {name:/Reset filters|重設篩選/}).click()
    assert.equal(await page.getByLabel('Filter events by status').inputValue(), 'all')
    assert.equal(await page.getByLabel('Search events').inputValue(), '')
    assert.equal(await rows.count(), 3, 'clearing filters restores all events')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
