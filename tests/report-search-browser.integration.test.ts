import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

test('browser searches report rows by group name', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-group-search')
    scope = await workspace(identity, 'Report group search')
    const group = await data(await request('/api/v1/groups', 'POST', identity, scope, {name:'Searchable group'}))
    const assigned = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Grouped search target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Ungrouped search target',type:'http',url:'http://127.0.0.1:2/',active:false}))
    await data(await request('/api/v1/groups/move', 'POST', identity, scope, {monitorIds:[assigned.data.id], groupId:group.data.id}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = [], apiCalls: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => { if (req.url().includes('/api/v1/monitors/uptime-batch')) apiCalls.push(req.url()) })
    await page.goto(`${base}/reports`)
    const rows = page.locator('table tbody tr.hover-row')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 2)
    const input = page.getByLabel('Search monitors'), count = page.getByLabel('Report rows count')
    const beforeSearch = apiCalls.length
    await input.fill('Searchable group')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 1)
    assert.match(await rows.first().innerText(), /Grouped search target/)
    assert.equal((await count.innerText()).trim(), '1 / 2')
    await page.waitForURL(/q=/)
    assert.equal(apiCalls.length, beforeSearch, 'searching by group name makes no uptime requests')
    await input.fill('')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 2)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser searches loaded report rows without extra API calls', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-search-ui')
    scope = await workspace(identity, 'Report search UI')
    for (const name of ['Alpha health','Alpha queue','Beta health']) {
      await data(await request('/api/v1/monitors', 'POST', identity, scope, {name,type:'http',url:'http://127.0.0.1:1/',active:true}))
    }
    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = [], apiCalls: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => { if (req.url().includes('/api/v1/monitors') || req.url().includes('/api/v1/monitors/uptime-batch')) apiCalls.push(req.url()) })
    await page.goto(`${base}/reports`)
    const rows = page.locator('table tbody tr.hover-row')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 3)

    const before = apiCalls.length
    const count = page.getByLabel('Report rows count')
    await count.waitFor()
    assert.equal(await count.getAttribute('role'), 'status')
    assert.equal(await count.getAttribute('aria-live'), 'polite')
    assert.equal(await count.getAttribute('aria-atomic'), 'true')
    const input = page.getByLabel('Search monitors')
    await input.fill('Alpha')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 2)
    assert.equal((await count.innerText()).trim(), '2 / 3')
    await input.fill('queue')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 1)
    assert.equal((await count.innerText()).trim(), '1 / 3')
    assert.match(await rows.first().innerText(), /Alpha queue/)
    assert.equal(apiCalls.length, before, 'typing does not issue monitor/uptime API requests')

    await input.fill('')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 3)

    const emptyState = page.getByText(/No events match these filters|沒有符合條件的事件/)
    const csvButton = page.getByRole('button', {name:/CSV/})
    await input.fill('no-such-monitor')
    await emptyState.waitFor()
    assert.equal((await count.innerText()).trim(), '0 / 3')
    assert.equal(await csvButton.isDisabled(), true, 'an empty result cannot be exported as a header-only CSV')
    const callsAtEmpty = apiCalls.length
    await page.getByRole('button', {name:/Reset filters|重設篩選/}).last().click()
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 3)
    await page.waitForFunction(() => !/(?:^|[?&])(?:q|status|focus)=/.test(location.search))
    assert.equal((await count.innerText()).trim(), '3 / 3')
    assert.equal(await input.inputValue(), '', 'the empty-state reset clears the search box')
    assert.equal(await csvButton.isDisabled(), false, 'CSV export is re-enabled with rows')
    assert.equal(apiCalls.length, callsAtEmpty, 'resetting the empty state makes no monitor/uptime requests')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
