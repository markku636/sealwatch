import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser triages important events on the dashboard', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('dashboard-events-ui')
    scope = await workspace(identity, 'Dashboard events UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Dashboard events target',type:'http',url:'http://127.0.0.1:1/',active:true}))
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
    let fail = true
    await page.route('**/api/v1/monitors/events*', async route => {
      if (fail) await route.fulfill({status:500, contentType:'application/json', body:'{}'})
      else await route.continue()
    })
    await page.goto(`${base}/dashboard`)
    const events = page.locator('details').filter({has: page.locator('[aria-label="Dashboard event summary"]')})
    await events.locator('summary').waitFor()
    const alert = page.getByRole('alert').last()
    await alert.waitFor()
    assert.equal(await page.getByLabel('Dashboard event summary').count(), 0, 'a failed event load is not reported as zero events')
    assert.equal(await page.getByText(/No events match these filters|沒有符合條件的事件|No recent status changes/).count(), 0, 'no fake empty state on failure')
    fail = false
    await alert.getByRole('button', {name:/Retry|重試/}).click()
    await page.getByLabel('Dashboard event summary').waitFor()
    assert.equal(await alert.count(), 0, 'a successful retry clears the error')

    await events.locator('summary').click()
    await events.getByText('Dashboard events target').first().waitFor()
    const summary = page.getByLabel('Dashboard event summary')
    assert.ok((await summary.innerText()).split('\n').filter(line => /:\s*1/.test(line)).length >= 2, 'down and maintenance counts are shown')
    const rows = events.locator('table tbody tr')
    assert.equal(await rows.count(), 3)

    await page.getByLabel('Filter dashboard events by status').selectOption('down')
    assert.equal(await rows.count(), 1, 'status filter narrows dashboard events')
    await page.getByLabel('Search dashboard events').fill('refused')
    await page.waitForTimeout(150)
    assert.equal(await rows.count(), 1, 'keyword filter works')
    await page.getByLabel('Search dashboard events').fill('no-such-code')
    const empty = events.getByText(/No events match these filters|沒有符合條件的事件/)
    await empty.waitFor()
    await empty.locator('..').getByRole('button', {name:/Reset filters|重設篩選/}).click()
    assert.equal(await page.getByLabel('Filter dashboard events by status').inputValue(), 'all')
    assert.equal(await page.getByLabel('Search dashboard events').inputValue(), '')
    assert.equal(await rows.count(), 3, 'clearing filters restores all events')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
