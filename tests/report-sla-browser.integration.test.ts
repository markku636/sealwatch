import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser changes the SLA target and keeps chips consistent', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-sla-ui')
    scope = await workspace(identity, 'Report SLA UI')
    for (const name of ['SLA good','SLA borderline','SLA bad']) {
      await data(await request('/api/v1/monitors', 'POST', identity, scope, {name,type:'http',url:'http://127.0.0.1:1/',active:true}))
    }
    const now = Date.now()
    const monitors = await data(await request('/api/v1/monitors','GET',identity,scope))
    const beats:any[] = []
    for (const monitor of monitors.data) {
      const uptime = monitor.name === 'SLA good' ? 1 : monitor.name === 'SLA borderline' ? 0.995 : 0.9
      const total = 200, up = Math.round(total * uptime)
      for (let i = 0; i < total; i++) beats.push({
        monitorId:monitor.id, status:i < up ? 1 : 0, time:new Date(now - (total-i)*60000),
        coverageSeconds:60, ping:5,
      })
    }
    await prisma.heartbeat.createMany({data:beats})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = [], apiCalls: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => { if (request.url().includes('/api/v1/monitors/uptime-batch')) apiCalls.push(request.url()) })
    await page.goto(`${base}/reports`)
    await page.getByText('SLA good').first().waitFor()

    const focus = page.getByLabel('Report focus')
    const defaultText = await focus.innerText()
    assert.match(defaultText, /99%/)
    const callsBefore = apiCalls.length
    await page.getByLabel('SLA target').selectOption('99.9')
    const strictText = await focus.innerText()
    assert.match(strictText, /99\.9%/)
    assert.notEqual(strictText, defaultText, 'changing the target updates the chips')
    const borderline = page.locator('table tbody tr.hover-row').filter({hasText:'SLA borderline'})
    assert.match(await borderline.locator('span[title*="SLA"]').first().getAttribute('class') || '', /yellow|orange|green/)
    assert.match(await borderline.locator('span[title*="SLA"]').first().getAttribute('title') || '', /99\.9/)
    assert.match(await page.getByLabel('Report summary').innerText(), /99\.9%/)

    const budgetIndex = (await page.locator('table thead th').allInnerTexts()).findIndex(text => /Budget left|剩餘錯誤預算/.test(text))
    assert.ok(budgetIndex >= 0, 'the budget column is present')
    assert.match((await borderline.locator('td').nth(budgetIndex).innerText()).trim(), /^42$/, 'budget is recomputed at the new target')
    assert.equal(apiCalls.length, callsBefore, 'changing the target makes no new uptime requests')

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.match(csv, /SLA borderline[^\n]*"42"/, 'CSV follows the recomputed budget')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
