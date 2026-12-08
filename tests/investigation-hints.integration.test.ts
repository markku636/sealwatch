import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// D12：調查證據包的「可能原因」——改設定後開始失敗、同時失敗的其他監控、連續失敗；健康的監控沒有提示；詳情頁顯示
test('investigation bundle explains likely causes', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('hints-owner'); scope = await workspace(identity, 'Hints')
    const create = async (name: string, active = false) => (await data(await request('/api/v1/monitors', 'POST', identity, scope, {name, type:'push', active}))).data.id
    const id = await create('Checkout API'), healthy = await create('Healthy')
    const now = Date.now(), minute = 60_000
    // 設定第 2 版時正常，改成第 3 版後連續 HTTP_STATUS 失敗
    await prisma.heartbeat.createMany({data:[
      ...[6, 5, 4].map(m => ({monitorId:id, status:1, time:new Date(now - m * minute), ping:80, checkCode:'CHECK_OK', configVersion:2})),
      ...[3, 2, 1].map(m => ({monitorId:id, status:0, time:new Date(now - m * minute), ping:0, checkCode:'HTTP_STATUS', configVersion:3})),
      {monitorId:healthy, status:1, time:new Date(now - minute), ping:50, checkCode:'CHECK_OK', configVersion:1},
    ]})
    // 同一時間另外 3 個啟用中的監控也轉 DOWN
    for (const name of ['DB', 'Cache', 'Search']) {
      const other = await create(name, true)
      // 啟用中的監控 worker 也會檢查（push 型別不會主動檢查），直接寫入狀態
      await prisma.monitorState.upsert({where:{monitorId:other}, update:{status:0, checkCode:'NETWORK_ERROR', checkedAt:new Date(now - 2 * minute), statusChangedAt:new Date(now - 2 * minute)},
        create:{monitorId:other, workspaceId:scope.workspaceId, environmentId:scope.environmentId, status:0, ping:0, checkCode:'NETWORK_ERROR', checkedAt:new Date(now - 2 * minute), statusChangedAt:new Date(now - 2 * minute)}})
    }

    const bundle = (await data(await request(`/api/v1/monitors/${id}/investigation`, 'GET', identity, scope))).data
    const ids = bundle.hints.map((hint: any) => hint.id)
    assert.deepEqual(ids.slice(0, 3), ['http-status', 'config-change', 'shared'], JSON.stringify(bundle.hints))
    assert.equal(bundle.hints.find((hint: any) => hint.id === 'shared').params.count, 3)
    assert.ok(ids.includes('since'))
    assert.match(bundle.agentHint, /Likely causes \(rule-based, not certain\):\n- \[high\] The server returns an unexpected HTTP status/)
    assert.deepEqual((await data(await request(`/api/v1/monitors/${healthy}/investigation`, 'GET', identity, scope))).data.hints, [])
    // 證據包只帶主機名（url 是加密欄位，要解開才拿得到）
    const web = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Web', type:'http', url:'https://shop.example.com/cart?token=abc', active:false}))).data.id
    const webBundle = (await data(await request(`/api/v1/monitors/${web}/investigation`, 'GET', identity, scope))).data
    assert.equal(webBundle.monitor.urlHost, 'shop.example.com')
    assert.ok(!JSON.stringify(webBundle).includes('token=abc'))

    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${id}`)
    await page.waitForFunction(() => !!(document.querySelector('#__nuxt') as any)?.__vue_app__)
    const panel = page.getByTestId('investigation-hints')
    for (let attempt = 0; attempt < 5 && !(await panel.count()); attempt++) {
      await page.getByRole('button', {name: 'Investigate'}).click()
      await panel.waitFor({timeout: 3000}).catch(() => {})
    }
    assert.equal(await panel.locator('[data-hint]').count(), ids.length)
    assert.match(await panel.locator('[data-hint="shared"]').innerText(), /Likely\s*3 other monitors started failing at the same time/)
    assert.match(await panel.locator('[data-hint="config-change"]').innerText(), /Review the last edit/)
    await panel.screenshot({path:'.data/validation-logs/investigation-hints.png'})
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup([identity].filter(Boolean) as Identity[], [scope].filter(Boolean) as Scope[])
  }
})
