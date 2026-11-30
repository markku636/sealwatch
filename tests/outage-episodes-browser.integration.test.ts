import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser summarizes outage episodes and MTTR on monitor detail', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('outage-episodes-ui')
    scope = await workspace(identity, 'Outage episodes UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Outage target',type:'http',url:'http://127.0.0.1:1/',active:true,interval:60}))
    const now = Date.now()
    const beats = [
      {minutesAgo:12, status:0, code:'TIMEOUT'}, {minutesAgo:11, status:0, code:'TIMEOUT'},
      {minutesAgo:10, status:1}, {minutesAgo:9, status:1},
      {minutesAgo:4, status:0, code:'CONNECTION_REFUSED'}, {minutesAgo:3, status:0, code:'CONNECTION_REFUSED'},
      {minutesAgo:2, status:0, code:'CONNECTION_REFUSED'}, {minutesAgo:1, status:1},
    ]
    await prisma.heartbeat.createMany({data:beats.map(beat => ({
      monitorId:monitor.data.id, status:beat.status, time:new Date(now - beat.minutesAgo*60000),
      coverageSeconds:60, ping:5, checkCode:beat.code || null,
    }))})
    await prisma.monitorState.create({data:{
      monitorId:monitor.data.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId,
      status:1, ping:5, checkCode:'OK', checkedAt:new Date(now), statusChangedAt:new Date(now),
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
    await page.getByText('Outage target').first().waitFor()

    const panel = page.getByLabel('Outage episodes')
    await panel.getByText('MTTR').waitFor()
    const text = await panel.innerText()
    assert.match(text, /:\s*2/, 'two outage episodes are counted')
    assert.match(text, /\d+m/, 'durations are readable')
    assert.equal(await panel.locator('tbody tr').count(), 2, 'latest two episodes are listed')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
