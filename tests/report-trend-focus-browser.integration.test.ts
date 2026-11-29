import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser filters the report by improving and declining comparisons', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('trend-focus-ui')
    scope = await workspace(identity, 'Trend focus UI')
    const improving = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Trend improving',type:'http',url:'http://127.0.0.1:1/',active:true}))
    const declining = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Trend declining',type:'http',url:'http://127.0.0.1:2/',active:true}))
    const stable = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Trend stable',type:'http',url:'http://127.0.0.1:3/',active:true}))
    const now = Date.now()
    await prisma.heartbeat.createMany({data:[
      {monitorId:improving.data.id, status:1, time:new Date(now-72*3600_000), coverageSeconds:7200, ping:5},
      {monitorId:improving.data.id, status:0, time:new Date(now-2*3600_000), coverageSeconds:7200, ping:5},
      {monitorId:declining.data.id, status:1, time:new Date(now-2*3600_000), coverageSeconds:7200, ping:5},
      {monitorId:declining.data.id, status:0, time:new Date(now-48*3600_000), coverageSeconds:3600, ping:5},
      {monitorId:stable.data.id, status:1, time:new Date(now-2*3600_000), coverageSeconds:7200, ping:5},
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
    await page.getByText('Trend stable').first().waitFor()
    await page.getByLabel('Compare with period').selectOption('24h')
    await page.waitForFunction(() => document.querySelectorAll('table thead th').length === 13)

    const focus = page.getByLabel('Report focus')
    const rows = page.locator('table tbody tr.hover-row')
    await focus.getByRole('button').filter({hasText:/Declining|惡化中/}).click()
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 1)
    assert.match(await rows.first().innerText(), /Trend declining/)
    await page.waitForURL(/focus=declining/)
    assert.match(page.url(), /focus=declining/)

    await focus.getByRole('button').filter({hasText:/Improving|改善中/}).click()
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 1)
    assert.match(await rows.first().innerText(), /Trend improving/)

    const summary = page.getByLabel('Report summary')
    await summary.getByRole('button').filter({hasText:/Declining|惡化中/}).click()
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 1)
    assert.match(await rows.first().innerText(), /Trend declining/)

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.match(csv, /Trend declining/)
    assert.doesNotMatch(csv, /Trend improving/)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
