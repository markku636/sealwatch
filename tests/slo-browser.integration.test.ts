import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'
import {evaluateSloAlerts} from '../server/services/monitor/slo-alerts'

// D6：SLO 與錯誤預算——API 存取、燒速判斷、告警只發一次、詳情頁卡片、表單
test('SLO: target + window saved, fast burn and exhausted states, alert once per bucket, card and form', {timeout:150000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('slo'); scope = await workspace(identity, 'SLO')
    const later = new Date(Date.now() + 86_400_000)
    // 只給目標 → 視窗預設 30 天；不合法的目標被擋
    const burning = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'SLO burning', type:'http', url:'http://127.0.0.1:9/', sloTarget:99.9}))).data
    const exhausted = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'SLO exhausted', type:'http', url:'http://127.0.0.1:9/b', sloTarget:99, sloWindowDays:7}))).data
    assert.equal((await request('/api/v1/monitors', 'POST', identity, scope, {name:'Bad SLO', type:'http', url:'http://127.0.0.1:9/c', sloTarget:100})).status, 400)
    assert.equal((await request('/api/v1/monitors', 'POST', identity, scope, {name:'Bad window', type:'http', url:'http://127.0.0.1:9/d', sloTarget:99, sloWindowDays:14})).status, 400)
    // 排程器別插手（不然它會自己寫心跳）
    await prisma.monitor.updateMany({where:{id:{in:[burning.id, exhausted.id]}}, data:{nextCheckAt:later}})
    const dto = (await data(await request(`/api/v1/monitors/${burning.id}`, 'GET', identity, scope))).data
    assert.deepEqual([dto.sloTarget, dto.sloWindowDays], [99.9, 30])

    // burning：30 分鐘前開始 DOWN（30 分鐘 < 43 分鐘預算，但 1 小時燒速 500 倍）；exhausted：最近 2 小時都 DOWN（7 天 99% 預算 100.8 分鐘）
    const now = Date.now()
    await prisma.heartbeat.createMany({data:[
      // coverage_seconds 上限 7200：分段寫
      {monitorId:burning.id, status:1, time:new Date(now - 5 * 3_600_000), coverageSeconds:7200},
      {monitorId:burning.id, status:1, time:new Date(now - 3 * 3_600_000), coverageSeconds:7200},
      {monitorId:burning.id, status:1, time:new Date(now - 3_600_000), coverageSeconds:1800},
      {monitorId:burning.id, status:0, time:new Date(now - 30 * 60_000), coverageSeconds:1800},
      {monitorId:exhausted.id, status:1, time:new Date(now - 3 * 3_600_000), coverageSeconds:3600},
      {monitorId:exhausted.id, status:0, time:new Date(now - 2 * 3_600_000), coverageSeconds:7200},
    ]})
    const slo = async (id: number) => (await data(await request(`/api/v1/monitors/${id}/uptime`, 'GET', identity, scope, undefined))).data
    const burnSlo = (await data(await request(`/api/v1/monitors/${burning.id}/uptime?period=24h&slo=true`, 'GET', identity, scope))).data.slo
    assert.equal(burnSlo.state, 'fast-burn', JSON.stringify(burnSlo))
    assert.equal(burnSlo.budgetMs, 2_592_000)
    assert.ok(burnSlo.burnRate1h >= 14.4 && burnSlo.burnRate6h >= 6)
    const exhaustedSlo = (await data(await request(`/api/v1/monitors/${exhausted.id}/uptime?period=24h&slo=true`, 'GET', identity, scope))).data.slo
    assert.equal(exhaustedSlo.state, 'exhausted')
    assert.equal(exhaustedSlo.windowDays, 7)
    assert.equal((await slo(burning.id)).slo, undefined, 'SLO only when asked')

    // 告警：每個監控／通道一次；再跑一次不重發
    const channel = await prisma.notification.create({data:{name:'SLO channel', type:'webhook', active:true, isDefault:false, config:{url:'http://127.0.0.1:1/notify'}, workspaceId:scope.workspaceId, userId:identity.id}})
    await prisma.monitorNotification.createMany({data:[{monitorId:burning.id, notificationId:channel.id}, {monitorId:exhausted.id, notificationId:channel.id}]})
    assert.ok(await evaluateSloAlerts(prisma) >= 2)
    const outbox = await prisma.notificationOutbox.findMany({where:{workspaceId:scope.workspaceId, eventType:'slo'}, select:{monitorId:true, payload:true}})
    assert.deepEqual(outbox.map(row => (row.payload as any).code).sort(), ['SLO_BUDGET_EXHAUSTED', 'SLO_FAST_BURN'])
    assert.match((outbox.find(row => row.monitorId === exhausted.id)!.payload as any).detail, /used its whole error budget/)
    await evaluateSloAlerts(prisma)
    assert.equal(await prisma.notificationOutbox.count({where:{workspaceId:scope.workspaceId, eventType:'slo'}}), 2, 'deduplicated')

    // 詳情頁卡片與表單
    const context = await browser.newContext({viewport:{width:1280,height:1100}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${burning.id}`, {waitUntil:'domcontentloaded'})
    await page.getByTestId('slo-card').waitFor({timeout:20000})
    assert.equal(await page.getByTestId('slo-state').innerText(), 'Burning fast')
    assert.match(await page.getByTestId('slo-card').innerText(), /SLO 99\.9% · 30 days[\s\S]*43m 12s/)
    await page.screenshot({path:'.data/validation-logs/slo-card.png'})
    // 報表：有 SLO 的監控用自己的目標算預算，並標出來
    await page.goto(`${base}/reports`, {waitUntil:'domcontentloaded'})
    await page.getByTestId('report-row-slo').first().waitFor({timeout:20000})
    assert.deepEqual((await page.getByTestId('report-row-slo').allInnerTexts()).sort(), ['SLO 99%', 'SLO 99.9%'])
    // 儀表板：有風險的 SLO（用完的排前面）；summary 只有 ?slo=true 才附
    const summary = (await data(await request('/api/v1/monitors/summary?slo=true', 'GET', identity, scope))).data
    assert.equal(summary.slo.tracked, 2)
    assert.deepEqual(summary.slo.atRisk.map((row: any) => [row.name, row.state]), [['SLO exhausted', 'exhausted'], ['SLO burning', 'fast-burn']])
    assert.equal((await data(await request('/api/v1/monitors/summary', 'GET', identity, scope))).data.slo, undefined)
    await page.goto(`${base}/dashboard`, {waitUntil:'domcontentloaded'})
    await page.getByTestId('slo-at-risk').waitFor({timeout:20000})
    assert.deepEqual(await page.locator('[data-testid="slo-at-risk"] tr[data-slo-state]').evaluateAll(rows => rows.map(row => row.getAttribute('data-slo-state'))), ['exhausted', 'fast-burn'])
    assert.match(await page.getByTestId('slo-at-risk').innerText(), /2 of 2 tracked SLOs[\s\S]*SLO exhausted[\s\S]*Budget exhausted/)
    await page.goto(`${base}/monitors/${burning.id}/edit`, {waitUntil:'domcontentloaded'})
    await page.getByTestId('slo-target').waitFor()
    assert.equal(await page.getByTestId('slo-target').inputValue(), '99.9')
    await page.getByTestId('slo-target').fill('99.5')
    await page.getByTestId('slo-window').selectOption('7')
    assert.match(await page.getByTestId('slo-budget-preview').innerText(), /50m 24s/)
    await page.locator('form button[type="submit"]').click()
    await page.waitForURL(url => !url.pathname.endsWith('/edit'), {timeout:15000})
    const saved = (await data(await request(`/api/v1/monitors/${burning.id}`, 'GET', identity, scope))).data
    assert.deepEqual([saved.sloTarget, saved.sloWindowDays], [99.5, 7])
    // 清空目標 → 不追蹤，視窗一併清掉
    assert.equal((await request(`/api/v1/monitors/${burning.id}`, 'PUT', identity, scope, {sloTarget:null})).status, 200)
    const cleared = (await data(await request(`/api/v1/monitors/${burning.id}`, 'GET', identity, scope))).data
    assert.deepEqual([cleared.sloTarget, cleared.sloWindowDays], [null, null])
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
