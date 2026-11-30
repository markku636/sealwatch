import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser groups the availability report by monitor group', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('reports-groups-ui')
    scope = await workspace(identity, 'Reports groups UI')
    const alpha = await data(await request('/api/v1/groups', 'POST', identity, scope, {name:'Alpha group'}))
    const beta = await data(await request('/api/v1/groups', 'POST', identity, scope, {name:'Beta group'}))
    const first = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Grouped first',type:'http',url:'http://127.0.0.1:1/',active:true}))
    const second = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Grouped second',type:'http',url:'http://127.0.0.1:2/',active:true}))
    await data(await request('/api/v1/groups/move', 'POST', identity, scope, {monitorIds:[first.data.id], groupId:alpha.data.id}))
    await data(await request('/api/v1/groups/move', 'POST', identity, scope, {monitorIds:[second.data.id], groupId:beta.data.id}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports`)

    await page.getByRole('button', {name:/Toggle group Alpha group/}).waitFor()
    assert.equal(await page.getByText('Grouped first').count(), 1)
    assert.equal(await page.getByText('Grouped second').count(), 1)
    await page.getByRole('button', {name:/Toggle group Beta group/}).click()
    assert.equal(await page.getByText('Grouped second').isVisible(), false, 'collapsing a group hides its rows')

    await page.getByLabel('Filter report by group').selectOption(String(alpha.data.id))
    await page.getByRole('button', {name:/Toggle group Alpha group/}).waitFor()
    assert.equal(await page.getByText('Grouped second').count(), 0, 'group filter limits the report')
    assert.equal(await page.getByText('Grouped first').count(), 1)

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.match(csv, /"Group"/)
    assert.match(csv, /Alpha group/)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser offers a reset when a group filter matches no monitors', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-empty-group')
    scope = await workspace(identity, 'Report empty group')
    const group = await data(await request('/api/v1/groups', 'POST', identity, scope, {name:'Empty group'}))
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Ungrouped monitor',type:'http',url:'http://127.0.0.1:1/',active:false}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports`)
    await page.getByText('Ungrouped monitor').first().waitFor()
    await page.getByLabel('Filter report by group').selectOption(String(group.data.id))
    await page.getByText(/No events match these filters|沒有符合條件的事件/).waitFor()
    assert.equal(await page.getByText(/No monitors to report yet|尚無可產生報表/).count(), 0)
    await page.getByRole('button', {name:/Reset filters|重設篩選/}).last().click()
    await page.getByText('Ungrouped monitor').first().waitFor()
    await page.waitForFunction(() => !location.search.includes('group='))
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser keeps group table order, pagination and CSV in sync', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-group-order')
    scope = await workspace(identity, 'Report group order')
    const alpha = await data(await request('/api/v1/groups', 'POST', identity, scope, {name:'Alpha group'}))
    const beta = await data(await request('/api/v1/groups', 'POST', identity, scope, {name:'Beta group'}))
    const good = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Alpha good',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const bad = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Alpha bad',type:'http',url:'http://127.0.0.1:2/',active:false}))
    const mid = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Beta mid',type:'http',url:'http://127.0.0.1:3/',active:false}))
    await data(await request('/api/v1/groups/move', 'POST', identity, scope, {monitorIds:[good.data.id,bad.data.id], groupId:alpha.data.id}))
    await data(await request('/api/v1/groups/move', 'POST', identity, scope, {monitorIds:[mid.data.id], groupId:beta.data.id}))
    await prisma.heartbeat.createMany({data:[
      {monitorId:good.data.id, status:1, time:new Date(Date.now()-3600_000), coverageSeconds:60, ping:5},
      {monitorId:bad.data.id, status:0, time:new Date(Date.now()-3600_000), coverageSeconds:60, ping:5},
      {monitorId:mid.data.id, status:1, time:new Date(Date.now()-7200_000), coverageSeconds:60, ping:5},
      {monitorId:mid.data.id, status:0, time:new Date(Date.now()-3600_000), coverageSeconds:60, ping:5},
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
    await page.getByText('Alpha good').first().waitFor()
    const rows = page.locator('table tbody tr.hover-row')
    assert.match((await rows.allInnerTexts()).join('\n'), /Alpha bad[\s\S]*Alpha good[\s\S]*Beta mid/, 'worst-first order is kept inside group blocks')

    await page.getByRole('button', {name:/Collapse all groups|全部收合/}).click()
    assert.equal(await rows.count(), 0, 'collapsing all groups hides every row')
    assert.equal(await page.getByRole('button', {name:/Toggle group Alpha group/}).getAttribute('aria-expanded'), 'false')
    assert.equal(await page.getByRole('button', {name:/Toggle group Beta group/}).getAttribute('aria-expanded'), 'false')
    await page.getByRole('button', {name:/Expand all groups|全部展開/}).click()
    assert.equal(await rows.count(), 3, 'expanding all groups restores every row')
    assert.equal(await page.getByRole('button', {name:/Toggle group Alpha group/}).getAttribute('aria-expanded'), 'true')

    const csvOrder = async () => {
      const downloadPromise = page.waitForEvent('download')
      await page.getByRole('button', {name:/CSV/}).click()
      const download = await downloadPromise, stream = await download.createReadStream()
      let csv = ''
      for await (const chunk of stream) csv += chunk.toString()
      return csv
    }
    let csv = await csvOrder()
    assert.ok(csv.indexOf('Alpha bad') < csv.indexOf('Alpha good') && csv.indexOf('Alpha good') < csv.indexOf('Beta mid'), 'CSV follows the displayed group order')

    await page.locator('th[aria-sort] button').filter({hasText:/Uptime|運作率/}).click()
    await page.waitForFunction(() => location.search.includes('dir=desc'))
    await page.waitForFunction(() => document.querySelector('table tbody tr.hover-row')?.textContent?.includes('Alpha good'))
    assert.match((await rows.allInnerTexts()).join('\n'), /Alpha good[\s\S]*Alpha bad[\s\S]*Beta mid/, 'reversing the sort reorders rows inside group blocks')
    csv = await csvOrder()
    assert.ok(csv.indexOf('Alpha good') < csv.indexOf('Alpha bad'), 'CSV follows the reversed order')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
