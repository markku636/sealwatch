import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'
import {monitorDbInput, hydrateMonitor, reserveMonitorId} from '../server/utils/monitor-secrets'
import {migrateLegacyAuditMonitors} from '../server/services/monitor/legacy-audit-types'
import {exampleMonitor} from '../scripts/create-wsa-examples.mjs'

// 2026-12-08：Website audit＋Security scan 合併成 Website Security audit
test('Website Security audit: legacy types convert (API and stored rows), form edits both parts, examples are valid', {timeout:150000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('wsa'); scope = await workspace(identity, 'Website Security audit')
    const later = new Date(Date.now() + 86_400_000)

    // 1. API 送舊型別 → 存成合併類型，另一半關閉（行為不變）
    const legacyApi = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {
      name:'Legacy via API', type:'security-scan', url:'https://scan.example/', active:false, body:JSON.stringify({minScore:50, failOn:'high'}),
    }))).data
    const viaApi = (await data(await request(`/api/v1/monitors/${legacyApi.id}`, 'GET', identity, scope))).data
    assert.equal(viaApi.type, 'website-security-audit')
    assert.deepEqual(JSON.parse(viaApi.body), {audit:{enabled:false}, security:{minScore:50, failOn:'high'}})

    // 2. 合併前就存在的加密資料：啟動時轉換（解開→轉換→重新加密），排程時間不變、configVersion +1
    // 加密 context 含監控 id，先保留 id 再封裝（與 API 建立時相同）
    const storedId = await reserveMonitorId(prisma)
    const stored = await prisma.monitor.create({data:monitorDbInput({id:storedId, userId:identity.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId,
      name:'Legacy stored audit', type:'site-audit', active:false, interval:86400, nextCheckAt:later,
      url:'https://audit.example/', body:JSON.stringify({url:'https://audit.example/?token=KEEP_SECRET', minScore:70, keyword:'Welcome'})})})
    assert.ok(await migrateLegacyAuditMonitors(prisma) >= 1)
    const converted = await prisma.monitor.findUniqueOrThrow({where:{id:stored.id}})
    assert.equal(converted.type, 'website-security-audit')
    assert.equal(converted.body, null, 'body stays sealed, never stored in plaintext')
    assert.deepEqual(JSON.parse(hydrateMonitor(converted).body), {url:'https://audit.example/?token=KEEP_SECRET', audit:{minScore:70, keyword:'Welcome'}, security:{enabled:false}})
    assert.equal(converted.nextCheckAt?.getTime(), later.getTime(), 'schedule untouched')
    assert.equal(converted.configVersion, stored.configVersion + 1)
    assert.equal(await migrateLegacyAuditMonitors(prisma), 0, 'second run has nothing left to convert')

    // 3. 表單：範例、兩半設定、至少保留一半
    const context = await browser.newContext({viewport:{width:1280,height:1100}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/add?type=website-security-audit`, {waitUntil:'networkidle'})
    const typeOptions = await page.locator('select').first().locator('option').allInnerTexts()
    assert.ok(typeOptions.some(text => /Website Security audit/.test(text)), typeOptions.join('|'))
    assert.ok(!typeOptions.some(text => /^Website audit \(scored\)$|^Security scan \(scored\)$/.test(text)), 'the two old types are no longer offered')
    await page.getByTestId('audit-example-fill').click()
    await page.getByTestId('wsa-security-settings').waitFor()
    assert.equal(await page.getByTestId('wsa-security-fail-on').inputValue(), 'high')
    assert.equal(await page.getByTestId('wsa-security-alert-new').isChecked(), true)
    await page.getByTestId('site-audit-min-score').fill('75'); await page.getByTestId('site-audit-min-score').blur()
    await page.getByTestId('wsa-security-min-score').fill('55'); await page.getByTestId('wsa-security-min-score').blur()
    // 關掉安全掃描後，網站健檢那一半不能再關（兩半至少留一個）
    await page.getByTestId('wsa-security-enabled').uncheck()
    assert.equal(await page.getByTestId('wsa-audit-enabled').isDisabled(), true)
    await page.getByTestId('wsa-security-enabled').check()
    await page.screenshot({path:'.data/validation-logs/website-security-audit-form.png', fullPage:true})
    await page.locator('form button[type="submit"]').click()
    await page.waitForURL(url => /\/monitors\/\d+$/.test(url.pathname), {timeout:20000})
    const id = Number(new URL(page.url()).pathname.split('/').pop())
    const saved = (await data(await request(`/api/v1/monitors/${id}`, 'GET', identity, scope))).data
    assert.equal(saved.type, 'website-security-audit')
    assert.equal(saved.interval, 86400, 'daily by default')
    const body = JSON.parse(saved.body)
    assert.equal(body.url, 'https://esim.226network.com/')
    assert.equal(body.audit.minScore, 75)
    assert.deepEqual({minScore:body.security.minScore, failOn:body.security.failOn, alertOnNew:body.security.alertOnNew, enabled:body.security.enabled}, {minScore:55, failOn:'high', alertOnNew:true, enabled:undefined})
    // 詳細頁：兩邊的報告區都出現；儀表板的類型篩選只有合併類型
    await page.getByRole('heading', {name:'Website audit reports'}).waitFor({timeout:20000})
    await page.getByRole('heading', {name:'Security scan reports'}).waitFor({timeout:20000})
    // 兩半各自的分數摘要（還沒有報告）
    await page.getByTestId('wsa-summary-audit').waitFor()
    assert.match(await page.getByTestId('wsa-summary-audit').innerText(), /Website audit[\s\S]*No reports yet/)
    assert.match(await page.getByTestId('wsa-summary-security').innerText(), /Security scan[\s\S]*No reports yet/)
    await page.goto(`${base}/dashboard`, {waitUntil:'domcontentloaded'})
    await page.getByTestId('dashboard-type-filter').waitFor()
    const filters = await page.getByTestId('dashboard-type-filter').locator('option').allInnerTexts()
    assert.ok(filters.includes('Website Security audit'), filters.join('|'))
    assert.ok(!filters.includes('Website audit') && !filters.includes('Security scan'))

    // 4. 範例網站腳本的設定都能通過 API 驗證並建立
    const example = exampleMonitor({name:'Example · own site', url:'https://own.example/', security:true})
    const competitor = exampleMonitor({name:'Example · competitor', url:'https://rival.example/', security:false})
    for (const monitor of [example, competitor]) {
      const created = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {...monitor, active:false}))).data
      const row = (await data(await request(`/api/v1/monitors/${created.id}`, 'GET', identity, scope))).data
      assert.equal(row.type, 'website-security-audit')
    }
    assert.equal(JSON.parse(competitor.body).security.enabled, false, 'no security probing of sites we do not own')
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
