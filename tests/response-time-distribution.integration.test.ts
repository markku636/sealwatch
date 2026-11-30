import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser shows response-time percentiles and highlights outliers', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('latency-chart-ui')
    scope = await workspace(identity, 'Latency chart UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Latency target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const now = Date.now()
    const samples = Array.from({length:20}, (_, i) => ({
      minutesAgo:i * 30 + 1,
      status:i === 7 ? 0 : 1,
      ping:i === 15 ? 500 : 10 + i,
    }))
    await prisma.heartbeat.createMany({data:samples.map(sample => ({
      monitorId:monitor.data.id, status:sample.status, ping:sample.ping,
      time:new Date(now - sample.minutesAgo*60000), coverageSeconds:60,
    }))})
    await prisma.heartbeat.create({data:{
      monitorId:monitor.data.id, status:1, ping:20, coverageSeconds:60,
      time:new Date(now - 7*30*60000),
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
    await page.getByText('Latency target').first().waitFor()

    const distribution = page.getByLabel('Response time distribution')
    await distribution.getByText(/p95:\s*\d+/).waitFor()
    const text = await distribution.innerText()
    assert.match(text, /p50:\s*\d+/)
    assert.match(text, /p95:\s*\d+/)
    assert.match(text, /:\s*1/, 'slow bucket count is shown')
    assert.equal(await page.locator('circle[fill="#fbbf24"]').count() > 0, true, 'outlier points are amber')
    assert.equal(await page.locator('circle[fill="#f87171"]').count() > 0, true, 'down points are red')

    const details = page.getByLabel('Response details')
    assert.equal(await page.getByLabel('Response data table').isVisible(), false, 'the data table starts collapsed')
    await details.locator('summary').press('Enter')
    const dataRows = page.getByLabel('Response data table').locator('tbody tr')
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Response data table"] tbody tr').length >= 1)
    assert.equal(await dataRows.count(), await page.locator('svg[aria-label="Response time chart"] circle').count(), 'the table mirrors chart points')
    const detailText = await page.getByLabel('Response data table').innerText()
    assert.match(detailText, /500ms/)
    assert.match(detailText, /Down|離線/)
    const mixedRow = dataRows.filter({hasText:/Some downtime|部分停機/}).first()
    const mixedCells = await mixedRow.locator('td').allInnerTexts()
    assert.match(mixedCells[1]!, /Some downtime|部分停機/)
    assert.equal(mixedCells.length, 5)
    assert.match(mixedCells[3]!, /^2$/, 'the bucket has two checks')
    assert.match(mixedCells[4]!, /^1$/, 'only one of them was down')

    await page.getByRole('button', {name:'7d'}).click()
    await page.waitForFunction(() => location.search.includes('period=7d'))
    await page.waitForTimeout(300)
    assert.equal(await dataRows.count(), await page.locator('svg[aria-label="Response time chart"] circle').count(), 'the table follows period changes')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
