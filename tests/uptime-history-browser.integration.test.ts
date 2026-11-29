import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser shows a 90-day availability heatmap on monitor detail', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('uptime-history-ui')
    scope = await workspace(identity, 'Uptime history UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Heatmap target',type:'http',url:'http://127.0.0.1:1/',active:true}))
    const today = new Date()
    await prisma.heartbeat.create({data:{
      monitorId: monitor.data.id, status:0, time:new Date(today.getTime() - 3600_000),
      coverageSeconds:3600, ping:5,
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

    await page.getByText('Heatmap target').first().waitFor({timeout:10000})
    const cells = page.locator('.uptime-history [title^="20"]')
    await page.waitForFunction(() => document.querySelectorAll('.uptime-history [title^="20"]').length === 90)
    assert.equal(await cells.count(), 90, '90 daily cells are rendered')
    const outage = page.locator('.uptime-history [title*="0.00% uptime"]')
    assert.ok(await outage.count() >= 1, 'the down day is present')
    const outageClass = await outage.first().getAttribute('class') || ''
    assert.match(outageClass, /bg-red-500/, 'outage day uses the red SLA colour')
    assert.match(await page.locator('.uptime-history').innerText(), /Outage Days|停機天數/)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
