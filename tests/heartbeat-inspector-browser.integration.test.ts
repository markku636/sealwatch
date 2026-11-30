import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser closes the heartbeat inspector with Close or Escape', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('inspector-close')
    scope = await workspace(identity, 'Inspector close')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Close inspector target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    await prisma.heartbeat.create({data:{monitorId:monitor.data.id, status:0, time:new Date(Date.now()-60_000), coverageSeconds:60, ping:5, important:true, checkCode:'CLOSE_CODE'}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.getByText('Close inspector target').first().waitFor()
    const bar = page.locator('button.heartbeat-bar:not(:disabled)').first()
    await bar.waitFor()
    const inspector = page.getByLabel('Heartbeat inspector')

    await bar.click()
    await inspector.waitFor()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    assert.equal(await inspector.count(), 0, 'Escape closes the inspector')
    assert.equal(await page.evaluate(id => document.activeElement?.getAttribute('data-beat-id') === id, await bar.getAttribute('data-beat-id')), true, 'focus returns to the heartbeat')

    await bar.click()
    await inspector.waitFor()
    await inspector.getByRole('button', {name:/Close|關閉/}).click()
    await page.waitForTimeout(200)
    assert.equal(await inspector.count(), 0, 'Close button closes the inspector')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser navigates heartbeat bars with arrow keys', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heartbeat-arrows')
    scope = await workspace(identity, 'Heartbeat arrows')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Arrow heartbeat target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    await prisma.heartbeat.createMany({data:[
      {monitorId:monitor.data.id, status:0, time:new Date(Date.now()-3600_000), checkCode:'ARROW_CODE', important:true, ping:5},
      {monitorId:monitor.data.id, status:1, time:new Date(Date.now()-1800_000), ping:12, important:true},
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
    await page.getByText('Arrow heartbeat target').first().waitFor()
    await page.waitForFunction(() => document.querySelectorAll('button.heartbeat-bar[data-beat-id]').length === 2)
    assert.equal(await page.locator('button.heartbeat-bar[tabindex="0"]').count(), 1, 'only one real bar is in the tab order')

    const bars = page.locator('button.heartbeat-bar:not(:disabled)')
    await bars.first().focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-beat-id')), await bars.nth(1).getAttribute('data-beat-id'))
    await page.keyboard.press('Home')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-beat-id')), await bars.first().getAttribute('data-beat-id'))
    await page.keyboard.press('End')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-beat-id')), await bars.nth(1).getAttribute('data-beat-id'))
    await page.keyboard.press('ArrowLeft')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-beat-id')), await bars.first().getAttribute('data-beat-id'))
    await page.keyboard.press('Enter')
    const inspector = page.getByLabel('Heartbeat inspector')
    await inspector.waitFor()
    assert.equal(await bars.first().getAttribute('aria-pressed'), 'true')
    await page.keyboard.press(' ')
    await page.waitForTimeout(200)
    assert.equal(await inspector.count(), 0, 'Space closes the inspector')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser skips empty heartbeat cells in keyboard navigation', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heartbeat-tab-skip')
    scope = await workspace(identity, 'Heartbeat tab skip')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Tab skip target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    await prisma.heartbeat.createMany({data:[
      {monitorId:monitor.data.id, status:0, time:new Date(Date.now()-3600_000), checkCode:'TAB_CODE', important:true, ping:5},
      {monitorId:monitor.data.id, status:1, time:new Date(Date.now()-1800_000), ping:12, important:true},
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
    await page.getByText('Tab skip target').first().waitFor()
    await page.waitForFunction(() => document.querySelectorAll('button.heartbeat-bar').length === 50)
    assert.equal(await page.locator('button.heartbeat-bar:disabled').count(), 48, 'empty cells are disabled')
    assert.equal(await page.locator('button.heartbeat-bar[aria-hidden="true"]').count(), 48, 'empty cells are hidden from assistive tech')

    const firstValid = page.locator('button.heartbeat-bar:not(:disabled)').first()
    await firstValid.focus()
    await page.keyboard.press('Shift+Tab')
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('heartbeat-bar')), false, 'Shift+Tab leaves the heartbeat row in one step')
    await firstValid.click()
    const inspector = page.getByLabel('Heartbeat inspector')
    assert.equal(await inspector.count(), 1, 'real heartbeats are still inspectable')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser keeps the inspected heartbeat locked to its id when new heartbeats arrive', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heartbeat-inspect-id')
    scope = await workspace(identity, 'Heartbeat inspect id')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Inspect id target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const now = Date.now()
    await prisma.heartbeat.createMany({data:[
      {monitorId:monitor.data.id, status:0, time:new Date(now-3600_000), checkCode:'LOCK_CODE', important:true, ping:5},
      {monitorId:monitor.data.id, status:1, time:new Date(now-1800_000), ping:12, important:true},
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
    await page.getByText('Inspect id target').first().waitFor()
    const bars = page.locator('button.heartbeat-bar[title^="20"]')
    await page.waitForFunction(() => document.querySelectorAll('button.heartbeat-bar[title^="20"]').length >= 2)
    const target = bars.nth(1)
    const targetTitle = await target.getAttribute('title')
    await target.click()
    const inspector = page.getByLabel('Heartbeat inspector')
    const before = await inspector.innerText()
    await inspector.getByRole('button', {name:/important events|重要事件/}).click()
    const searchBefore = await page.getByLabel('Search events').inputValue()

    await prisma.heartbeat.create({data:{monitorId:monitor.data.id, status:1, time:new Date(now+60_000), coverageSeconds:60, ping:7, important:true}})
    await prisma.monitorState.updateMany({where:{monitorId:monitor.data.id}, data:{revision:{increment:1}}})
    await page.waitForTimeout(800)

    const ringed = page.locator('button.heartbeat-bar.ring-2')
    assert.equal(await ringed.count(), 1, 'exactly one cell stays selected')
    assert.equal(await ringed.getAttribute('title'), targetTitle, 'the ring stays on the originally selected heartbeat')
    assert.equal(await inspector.innerText(), before, 'the inspector keeps the same heartbeat')
    assert.equal(await page.getByLabel('Search events').inputValue(), searchBefore, 'the event search is unchanged')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser inspects a heartbeat cell and filters events from it', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heartbeat-inspect-ui')
    scope = await workspace(identity, 'Heartbeat inspect UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Inspect target',type:'http',url:'http://127.0.0.1:1/',active:true}))
    const now = Date.now()
    await prisma.heartbeat.createMany({data:[
      {monitorId:monitor.data.id, status:0, time:new Date(now-3600_000), checkCode:'CONNECTION_REFUSED', important:true, ping:5},
      {monitorId:monitor.data.id, status:1, time:new Date(now-1800_000), ping:12, important:true},
    ]})
    await prisma.monitorState.create({data:{
      monitorId:monitor.data.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId,
      status:0, ping:5, checkCode:'CONNECTION_REFUSED', checkedAt:new Date(now-3600_000), statusChangedAt:new Date(now-3600_000),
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
    await page.getByText('Inspect target').first().waitFor()
    await page.waitForFunction(() => document.querySelectorAll('button.heartbeat-bar[title^="20"]').length >= 2)

    const bars = page.locator('button.heartbeat-bar[title^="20"]')
    await bars.first().click()
    const inspector = page.getByLabel('Heartbeat inspector')
    assert.match(await inspector.innerText(), /CONNECTION_REFUSED|Down/)
    await bars.first().click()
    assert.equal(await inspector.count(), 0, 'clicking the same cell closes the inspector')

    await bars.first().click()
    await inspector.getByRole('button', {name:/important events|重要事件/}).click()
    assert.equal(await page.getByLabel('Search events').inputValue(), 'CONNECTION_REFUSED')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
