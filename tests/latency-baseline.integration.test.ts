import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// D9：延遲對比平常——SQL 聚合同時段基準、normal／elevated／insufficient、跨 workspace 404、監控頁顯示
test('latency baseline compares the last hour with the same hours last week', {timeout:90000}, async () => {
  let identity: Identity | undefined, other: Identity | undefined, scope: Scope | undefined, otherScope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('baseline-owner'); other = await user('baseline-other')
    scope = await workspace(identity, 'Baseline'); otherScope = await workspace(other, 'Baseline other')
    const create = async (name: string) => (await data(await request('/api/v1/monitors', 'POST', identity, scope, {name, type:'push', active:false}))).data.id
    const id = await create('Steady'), empty = await create('Empty')
    const now = Date.now(), hour = 3_600_000, day = 24 * hour
    const beats: Array<{monitorId:number; status:number; time:Date; ping:number}> = []
    // 基準：過去 6 天、與「最近一小時」相同的時段，每天 10 筆約 100 ms；另放一筆 DOWN 與其他時段的慢資料（不該被算進去）
    for (let d = 1; d <= 6; d++) for (let i = 0; i < 10; i++) beats.push({monitorId:id, status:1, time:new Date(now - d * day - i * 5 * 60_000), ping:95 + (i % 3) * 5})
    beats.push({monitorId:id, status:0, time:new Date(now - 2 * day), ping:9000})
    for (let d = 1; d <= 6; d++) beats.push({monitorId:id, status:1, time:new Date(now - d * day - 8 * hour), ping:5000})
    // 最近一小時：正常
    for (let i = 0; i < 5; i++) beats.push({monitorId:id, status:1, time:new Date(now - i * 60_000 - 1000), ping:105})
    await prisma.heartbeat.createMany({data:beats})

    const baseline = async (monitorId: number, who = identity!, where = scope!) => request(`/api/v1/monitors/${monitorId}/latency-baseline`, 'GET', who, where)
    const normal = (await data(await baseline(id))).data
    assert.equal(normal.status, 'normal', JSON.stringify(normal))
    assert.equal(normal.baseline.samples, 60, 'only UP checks in the same hours')
    assert.equal(normal.baseline.median, 100)
    assert.equal(normal.recent.samples, 5)
    assert.equal((await data(await baseline(empty))).data.status, 'insufficient')
    assert.equal((await baseline(id, other, otherScope)).status, 404)

    // 最近一小時變慢 → elevated
    await prisma.heartbeat.createMany({data:Array.from({length:8}, (_, i) => ({monitorId:id, status:1, time:new Date(now - i * 30_000 - 500), ping:420}))})
    const elevated = (await data(await baseline(id))).data
    assert.equal(elevated.status, 'elevated'); assert.equal(elevated.recent.median, 420); assert.ok(elevated.ratio >= 4)

    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${id}`)
    const card = page.getByTestId('latency-baseline')
    await card.waitFor()
    assert.equal(await card.getAttribute('data-status'), 'elevated')
    assert.match(await card.innerText(), /420 ms vs 100 ms/)
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup([identity, other].filter(Boolean) as Identity[], [scope, otherScope].filter(Boolean) as Scope[])
  }
})
