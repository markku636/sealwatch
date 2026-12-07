import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// 請求時間分段：最近 24 小時各段中位數 vs 前 6 天，指出變慢的一段；監控頁顯示分段條與提示
test('request timing phases show which phase got slower', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('phases-owner'); scope = await workspace(identity, 'Phases')
    const create = async (name: string) => (await data(await request('/api/v1/monitors', 'POST', identity, scope, {name, type:'push', active:false}))).data.id
    const id = await create('Timed'), bare = await create('No timing')
    const now = Date.now(), hour = 3_600_000, day = 24 * hour
    const timing = (ttfb: number, reused = false) => ({dns:2, connect:reused ? null : 10, tls:reused ? null : 20, ttfb, download:5})
    const beats: any[] = []
    // 前 6 天：TTFB 約 80 ms；DOWN 心跳與 8 天前的資料不該算進來
    for (let d = 2; d <= 6; d++) for (let i = 0; i < 8; i++) beats.push({monitorId:id, status:1, time:new Date(now - d * day - i * hour), ping:117, timing:timing(80)})
    beats.push({monitorId:id, status:0, time:new Date(now - 3 * day), ping:9000, timing:timing(9000)})
    beats.push({monitorId:id, status:1, time:new Date(now - 8 * day), ping:9000, timing:timing(9000)})
    // 最近 24 小時：TTFB 變成 400 ms，一半重用連線
    for (let i = 0; i < 6; i++) beats.push({monitorId:id, status:1, time:new Date(now - i * 2 * hour - 1000), ping:420, timing:timing(400, i % 2 === 1)})
    beats.push({monitorId:bare, status:1, time:new Date(now - 60_000), ping:50})
    await prisma.heartbeat.createMany({data:beats})

    const phases = async (monitorId: number) => (await data(await request(`/api/v1/monitors/${monitorId}/latency-baseline`, 'GET', identity, scope))).data.phases
    const summary = await phases(id)
    assert.equal(summary.baseline.samples, 40, 'UP checks from the previous 6 days only')
    assert.equal(summary.recent.samples, 6)
    assert.deepEqual([summary.recent.ttfb, summary.recent.connect, summary.recent.dns], [400, 10, 2], 'null connect on reused connections is skipped')
    assert.equal(summary.baseline.ttfb, 80)
    assert.equal(summary.slowest, 'ttfb')
    assert.deepEqual(summary.changed, {phase:'ttfb', ratio:5, deltaMs:320})
    const none = await phases(bare)
    assert.equal(none.recent.samples, 0); assert.equal(none.changed, null)

    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${id}`)
    const card = page.getByTestId('request-phases')
    await card.waitFor()
    assert.equal(await card.getAttribute('data-changed'), 'ttfb')
    assert.match(await card.locator('[data-phase="ttfb"]').innerText(), /TTFB 400 ms \(usual 80 ms\)/)
    assert.match(await page.getByTestId('request-phase-hint').innerText(), /TTFB is 5× slower than usual \(\+320 ms\)/)
    await page.goto(`${base}/monitors/${bare}`)
    await page.getByTestId('latency-baseline').waitFor()
    assert.equal(await page.getByTestId('request-phases').count(), 0, 'hidden without timing data')
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup([identity].filter(Boolean) as Identity[], [scope].filter(Boolean) as Scope[])
  }
})
