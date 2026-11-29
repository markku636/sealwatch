import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser focuses the report on problem monitors', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-focus-ui')
    scope = await workspace(identity, 'Report focus UI')
    const good = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Focus good',type:'http',url:'http://127.0.0.1:1/',active:true}))
    const bad = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Focus bad',type:'http',url:'http://127.0.0.1:2/',active:true}))
    const paused = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Focus paused',type:'http',url:'http://127.0.0.1:3/',active:false}))
    const now = Date.now()
    await prisma.heartbeat.createMany({data:[
      {monitorId:good.data.id, status:1, time:new Date(now-3600_000), coverageSeconds:3600},
      {monitorId:bad.data.id, status:0, time:new Date(now-3600_000), coverageSeconds:3600},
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
    await page.getByText('Focus good').first().waitFor()
    const rows = page.locator('table tbody tr.hover-row')


    const focus = page.getByLabel('Report focus')
    assert.match(await focus.innerText(), /\d+/)
    assert.match(await page.getByLabel('Report summary').innerText(), /99%:\s*1/, 'summary excludes the no-data monitor')
    assert.match(await focus.getByRole('button').filter({hasText:/99%/}).innerText(), /:\s*1/, 'focus count matches the summary')
    await focus.getByRole('button').filter({hasText:/99%/}).click()
    for (let i = 0; i < 20 && await rows.count() !== 1; i++) await page.waitForTimeout(100)
    assert.match(await rows.first().innerText(), /Focus bad/)
    assert.match(await page.getByLabel('Report summary').innerText(), /1\s+(?:Monitors|監控數)/, 'summary follows the focus')
    assert.match(await page.locator('body').innerText(), /1\s*\/\s*3/, 'the displayed count follows the focus')

    await focus.getByRole('button').filter({hasText:/Paused|暫停/}).click()
    for (let i = 0; i < 20 && await rows.count() !== 1; i++) await page.waitForTimeout(100)
    assert.match(await rows.first().innerText(), /Focus paused/)
    assert.match(await page.getByLabel('Report summary').innerText(), /1\s+(?:Monitors|監控數)/)

    await focus.getByRole('button').filter({hasText:/Over budget|預算透支/}).click()
    await page.getByText(/No events match these filters|沒有符合條件的事件/).waitFor()
    assert.equal(await rows.count(), 0, 'unknown budgets are not overdrawn')
    await page.getByRole('button', {name:/Reset filters|重設篩選/}).last().click()
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 3)
    await focus.getByRole('button').filter({hasText:/Low coverage|覆蓋率不足/}).click()
    for (let i = 0; i < 20 && await rows.count() !== 2; i++) await page.waitForTimeout(100)
    assert.match(await page.locator('table').innerText(), /Focus paused/, 'the no-data monitor is still reachable via low coverage')

    await focus.getByRole('button').filter({hasText:/Paused|暫停/}).click()
    for (let i = 0; i < 20 && await rows.count() !== 1; i++) await page.waitForTimeout(100)
    assert.match(await page.getByLabel('Report summary').innerText(), /1\s+(?:Monitors|監控數)/)

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.match(csv, /Focus paused/)
    assert.doesNotMatch(csv, /Focus good/)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
