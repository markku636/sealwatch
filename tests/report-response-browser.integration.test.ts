import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser reports and sorts the average response time', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-response-ui')
    scope = await workspace(identity, 'Report response UI')
    const slow = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Slow target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const fast = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Fast target',type:'http',url:'http://127.0.0.1:2/',active:false}))
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'No data target',type:'http',url:'http://127.0.0.1:3/',active:false}))
    const now = Date.now()
    await prisma.heartbeat.createMany({data:[
      {monitorId:slow.data.id, status:1, time:new Date(now-5*60_000), coverageSeconds:60, ping:10},
      {monitorId:slow.data.id, status:1, time:new Date(now-4*60_000), coverageSeconds:60, ping:50},
      {monitorId:slow.data.id, status:0, time:new Date(now-3*60_000), coverageSeconds:60, ping:999},
      {monitorId:fast.data.id, status:1, time:new Date(now-4*60_000), coverageSeconds:60, ping:5},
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
    await page.getByText('Slow target').first().waitFor()

    const headers = (await page.locator('thead th').allInnerTexts()).map(text => text.trim())
    const pingIndex = headers.findIndex(text => /Avg response|平均回應/.test(text))
    assert.ok(pingIndex >= 0, 'the average response column is visible by default')
    const rows = page.locator('table tbody tr.hover-row')
    const slowRow = rows.filter({hasText:'Slow target'})
    assert.match((await slowRow.locator('td').nth(pingIndex).innerText()).trim(), /^30ms$/, 'DOWN pings are excluded from the average')
    const noDataRow = rows.filter({hasText:'No data target'})
    for (const label of [/Downtime|停機/, /Checks|檢查/, /Coverage|覆蓋率/]) {
      const index = headers.findIndex(text => label.test(text))
      assert.ok(index >= 0)
      assert.equal((await noDataRow.locator('td').nth(index).innerText()).trim(), '—', 'unknown values are not shown as zero')
    }

    await page.locator('th[aria-sort] button').filter({hasText:/Avg response|平均回應/}).click()
    await page.waitForFunction(() => location.search.includes('sort=avgPing'))
    assert.match((await rows.first().innerText()), /Fast target/, 'ascending sort puts the fastest monitor first')
    await page.reload()
    await page.getByText('Slow target').first().waitFor()
    assert.equal(await page.locator('th[aria-sort="ascending"] button').filter({hasText:/Avg response|平均回應/}).count(), 1, 'sort survives reload')

    await page.locator('th[aria-sort] button').filter({hasText:/Avg response|平均回應/}).click()
    await page.waitForFunction(() => location.search.includes('dir=desc'))
    assert.match(await rows.last().innerText(), /No data target/, 'missing response time stays last when descending')

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.match(csv, /"Avg response \(ms\)"/)
    assert.match(csv, /Slow target[^\n]*"30"/)
    assert.match(csv.trim().split('\n').at(-1) || '', /No data target.*"—"/, 'CSV marks unknown downtime and checks as dashes')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser shows a sortable response change when comparing periods', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-ping-delta')
    scope = await workspace(identity, 'Report ping delta')
    const target = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Delta target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Delta none',type:'http',url:'http://127.0.0.1:2/',active:false}))
    const now = Date.now()
    await prisma.heartbeat.createMany({data:[
      {monitorId:target.data.id, status:1, time:new Date(now-72*3600_000), coverageSeconds:60, ping:10},
      {monitorId:target.data.id, status:1, time:new Date(now-60*60_000), coverageSeconds:60, ping:100},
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
    await page.getByText('Delta target').first().waitFor()
    await page.getByLabel('Compare with period').selectOption('24h')
    await page.waitForFunction(() => document.querySelectorAll('thead th').length === 13)

    const headers = (await page.locator('thead th').allInnerTexts()).map(text => text.trim())
    const deltaIndex = headers.findIndex(text => /Response change|回應變化/.test(text))
    assert.ok(deltaIndex >= 0)
    const rows = page.locator('table tbody tr.hover-row')
    const targetRow = rows.filter({hasText:'Delta target'})
    const deltaCell = targetRow.locator('td').nth(deltaIndex).locator('span').first()
    assert.match((await deltaCell.innerText()).trim(), /-45ms/, 'the slower comparison window shows a negative delta')
    assert.match(await deltaCell.innerText(), /vs 100ms/, 'the compared baseline is shown')
    assert.match(await deltaCell.getAttribute('title') || '', /24h/, 'the tooltip names the comparison period')
    assert.match(await deltaCell.getAttribute('class') || '', /green/, 'a faster current window is green')

    await page.locator('th[aria-sort] button').filter({hasText:/Response change|回應變化/}).click()
    await page.waitForFunction(() => location.search.includes('sort=pingDelta'))
    assert.match(await rows.last().innerText(), /Delta none/, 'unknown deltas stay at the bottom')
    assert.match(await rows.last().innerText(), /—\s*vs\s*—/, 'missing baseline is shown as a dash')

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.match(csv, /"Response change \(ms\)"/)
    assert.match(csv, /Delta target[^\n]*"'-45"/, 'CSV escapes the leading minus for spreadsheet safety')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
