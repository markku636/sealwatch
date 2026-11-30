import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser summarizes the heartbeat window on monitor detail', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heartbeat-window-ui')
    scope = await workspace(identity, 'Heartbeat window UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Window target',type:'http',url:'http://127.0.0.1:1/',active:true}))
    const now = Date.now()
    const beats = [
      {status:0, minutesAgo:4, checkCode:'CONNECTION_REFUSED'},
      {status:0, minutesAgo:3, checkCode:'TIMEOUT'},
      {status:1, minutesAgo:2},
      {status:3, minutesAgo:1},
      {status:1, minutesAgo:0},
    ]
    await prisma.heartbeat.createMany({data:beats.map(beat => ({
      monitorId:monitor.data.id, status:beat.status, time:new Date(now - beat.minutesAgo*60000),
      coverageSeconds:60, ping:5, checkCode:beat.checkCode || null, important:false,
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
    await page.getByText('Window target').first().waitFor()

    const summary = page.getByLabel('Heartbeat window summary')
    for (let i = 0; i < 50 && /離線:\s*0/.test(await summary.innerText()); i++) await page.waitForTimeout(100)
    const text = await summary.innerText()
    assert.match(text, /:\s*2/, 'down count is shown')
    assert.match(text, /:\s*1/, 'maintenance count is shown')
    assert.match(text, /(?:Coverage|覆蓋率):\s*10% \(5\/50\)/, 'coverage exposes the 50-slot denominator')
    assert.match(text, /(?:Unknown|未知):\s*45/, 'missing slots are visible')
    assert.match(text, /→\s*\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, 'UTC window is fixed-format')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
