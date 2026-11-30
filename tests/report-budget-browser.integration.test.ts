import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser surfaces error budget in the availability report', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-budget-ui')
    scope = await workspace(identity, 'Report budget UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Budget target',type:'http',url:'http://127.0.0.1:1/',active:true}))
    await prisma.heartbeat.create({data:{monitorId:monitor.data.id,status:1,time:new Date(),coverageSeconds:3600,ping:5}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports`)
    await page.getByText('Budget target').first().waitFor()

    assert.equal(await page.locator('th[aria-sort]').filter({hasText:/Budget left|剩餘錯誤預算/}).count(), 1)
    const budgetIndex = (await page.locator('thead th').allInnerTexts()).findIndex(text => /Budget left|剩餘錯誤預算/.test(text))
    const budgetCell = page.locator('table tbody tr.hover-row td').nth(budgetIndex).locator('span').first()
    assert.match(await budgetCell.getAttribute('class') || '', /green/, 'a full 30d budget is green')
    await page.goto(`${base}/reports?sla=99.9&period=24h`)
    await page.getByText('Budget target').first().waitFor()
    assert.match(await budgetCell.getAttribute('class') || '', /green/, 'a full short-window strict budget is green too')
    await page.goto(`${base}/reports`)

    const focus = page.getByLabel('Report focus')
    assert.match(await focus.innerText(), /\d+/)
    await focus.getByRole('button').filter({hasText:/Over budget|預算透支/}).click()
    await page.waitForTimeout(200)
    assert.ok(await page.locator('table tbody tr.hover-row').count() <= 1)

    if (await page.locator('table tbody tr.hover-row').count() === 0) {
      assert.equal(await page.getByRole('button', {name:/CSV/}).isDisabled(), true)
    }
    await page.getByRole('button', {name:/Reset filters|重設篩選/}).last().click()
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length >= 1)

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.match(csv, /"Budget left \(min\)"/)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
