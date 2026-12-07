import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser warns when heartbeat checks are delayed', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('cadence-ui')
    scope = await workspace(identity, 'Cadence UI')
    const stale = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Cadence stale',type:'http',url:'http://127.0.0.1:1/',active:true,interval:60}))
    const fresh = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Cadence fresh',type:'http',url:'http://127.0.0.1:2/',active:true,interval:60}))
    const now = Date.now()
    // 排程器不能在測試期間跑「stale」：真的檢查一次就會產生新心跳，延遲警告就消失了（環境快時偶發失敗）
    await prisma.monitor.update({where:{id:stale.data.id}, data:{nextCheckAt:new Date(now + 86_400_000)}})
    await prisma.heartbeat.deleteMany({where:{monitorId:stale.data.id}})
    await prisma.heartbeat.createMany({data:[
      {monitorId:stale.data.id, status:1, time:new Date(now-10*60000), ping:5, coverageSeconds:60},
      {monitorId:stale.data.id, status:1, time:new Date(now-11*60000), ping:5, coverageSeconds:60},
      {monitorId:fresh.data.id, status:1, time:new Date(now-10000), ping:5, coverageSeconds:60},
    ]})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${stale.data.id}`)
    await page.getByText('Cadence stale').first().waitFor()

    const summary = page.getByLabel('Heartbeat window summary')
    await summary.getByText(/Delayed checks|檢查延遲/).waitFor()
    assert.match(await summary.innerText(), /10m ago|11m ago|\d+m ago/)

    await page.goto(`${base}/monitors/${fresh.data.id}`)
    await page.getByText('Cadence fresh').first().waitFor()
    assert.equal(await page.getByLabel('Heartbeat window summary').getByText(/Delayed checks|檢查延遲/).count(), 0)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
