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
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Latency target',type:'http',url:'http://127.0.0.1:1/',active:true}))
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
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
