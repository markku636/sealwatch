import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser reports how many monitors have no uptime data', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-unknown-uptime')
    scope = await workspace(identity, 'Report unknown uptime')
    const group = await data(await request('/api/v1/groups', 'POST', identity, scope, {name:'Known group'}))
    const known = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Known uptime',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const unknown = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Unknown uptime',type:'http',url:'http://127.0.0.1:2/',active:false}))
    await data(await request('/api/v1/groups/move', 'POST', identity, scope, {monitorIds:[unknown.data.id], groupId:group.data.id}))
    await prisma.heartbeat.create({data:{monitorId:known.data.id, status:1, time:new Date(Date.now()-60_000), coverageSeconds:60, ping:5}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports`)
    const summary = page.getByLabel('Report summary')
    await summary.getByText(/Unknown monitors|無資料監測數/).waitFor()
    assert.match(await summary.innerText(), /Unknown monitors:\s*1|無資料監測數:\s*1/)
    const groupHeader = page.getByRole('button', {name:/Toggle group Known group/})
    assert.match(await groupHeader.innerText(), /Unknown\s*1|未知\s*1/)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
