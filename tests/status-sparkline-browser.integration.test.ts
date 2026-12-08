import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// 狀態頁升級：每個監控卡片的回應時間小趨勢線（只用 UP 心跳；不足 3 筆不畫）
test('public status page shows a response time sparkline per monitor', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('status-spark'); scope = await workspace(identity, 'Status sparkline')
    const make = async (name: string) => (await data(await request('/api/v1/monitors', 'POST', identity, scope, {name, type:'http', url:'http://127.0.0.1:9/', active:false}))).data.id
    const withData = await make('Spark API'), sparse = await make('Spark sparse')
    const now = Date.now()
    await prisma.heartbeat.createMany({data:[
      ...[120, 180, 90, 240, 150].map((ping, i) => ({monitorId: withData, status: 1, ping, time: new Date(now - (6 - i) * 60_000)})),
      {monitorId: withData, status: 0, ping: 9000, time: new Date(now - 30_000)},
      {monitorId: sparse, status: 1, ping: 50, time: new Date(now - 60_000)},
    ]})
    const slug = 'spark-' + Date.now()
    await data(await request('/api/v1/status-pages', 'POST', identity, scope, {slug, title:'Sparkline', monitors:[withData, sparse]}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/status/${slug}`)
    const spark = page.getByTestId('ping-sparkline')
    await spark.first().waitFor({timeout:20000})
    assert.equal(await spark.count(), 1, 'the monitor with fewer than 3 checks gets no sparkline')
    assert.equal(await spark.getAttribute('aria-label'), 'Response time trend: 90–240 ms over the last 5 checks')
    assert.equal((await spark.locator('polyline').getAttribute('points'))!.split(' ').length, 5)
    // 平均回應時間也不算失敗的那一筆（9000 ms）
    assert.match(await page.locator('[data-testid="ping-sparkline"]').locator('xpath=..').innerText(), /156 ms/)
    await page.locator('.monitor-card, [class*="monitor"]').filter({has: spark}).first().screenshot({path:'.data/validation-logs/status-sparkline.png'}).catch(() => {})
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup([identity].filter(Boolean) as Identity[], [scope].filter(Boolean) as Scope[])
  }
})
