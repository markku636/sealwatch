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
    // 2026-12-11：網站健檢＋安全掃描在下拉只有一項（網站安全健檢），放在「網站與安全」分組。
    // 原本用 page.locator('select').first() 取到的是頁首的工作區下拉（工作區名稱剛好含 Website Security audit），改用 testid。
    const typeSelect = page.getByTestId('monitor-type-select')
    const typeOptions = await typeSelect.locator('option').allInnerTexts()
    assert.ok(typeOptions.some(text => /Website & security audit/.test(text)), typeOptions.join('|'))
    assert.equal(await typeSelect.locator('optgroup[label="Website & security"] option').count(), 1)
    assert.ok(!typeOptions.some(text => /^Website audit \(scored\)$|^Security scan \(scored\)$/.test(text)), 'the two old types are no longer offered')
    await page.getByTestId('audit-example-fill').click()
    await page.getByTestId('wsa-security-settings').waitFor()
    assert.equal(await page.getByTestId('wsa-security-fail-on').inputValue(), 'high')
    assert.equal(await page.getByTestId('wsa-security-alert-new').isChecked(), true)
    await page.getByTestId('site-audit-min-score').fill('75'); await page.getByTestId('site-audit-min-score').blur()
    await page.getByTestId('wsa-security-min-score').fill('55'); await page.getByTestId('wsa-security-min-score').blur()
    // 兩半至少留一個：兩個都取消時出現提示（送出會被擋，見 monitor-form-security-types-browser）
    await page.getByTestId('wsa-security-enabled').uncheck()
    await page.getByTestId('wsa-security-settings').waitFor({state:'detached'})
    await page.getByTestId('wsa-audit-enabled').uncheck()
    await page.getByTestId('wsa-parts-error').waitFor()
    await page.getByTestId('wsa-audit-enabled').check()
    await page.getByTestId('wsa-parts-error').waitFor({state:'detached'})
    await page.getByTestId('wsa-security-enabled').check()
    await page.getByTestId('wsa-security-settings').waitFor()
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

// I3：監控詳情直接列出最新一份報告的發現；分數卡在報告之前；#security 錨點；列表顯示分數而非 ms；viewer 不假設兩半都開
test('Website Security audit detail lists the latest findings inline and the list shows a score', {timeout:150000}, async () => {
  let owner: Identity | undefined, viewer: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    owner = await user('wsa-findings'); viewer = await user('wsa-findings-viewer'); scope = await workspace(owner, 'WSA findings')
    await data(await request(`/api/v1/workspaces/${scope.workspaceId}/members`, 'POST', owner, scope, {username:viewer.username, role:'viewer'}))
    const id = (await data(await request('/api/v1/monitors', 'POST', owner, scope, {
      name:'Findings site', type:'website-security-audit', url:'https://findings.example/', active:false,
      body:JSON.stringify({audit:{enabled:false}, security:{minScore:60}}),
    }))).data.id as number
    const finding = (rule: string, severity: string, extra: Record<string, unknown> = {}) => ({key:`${rule}|https://findings.example/|`, rule, severity, category:'headers',
      title:`標題 ${rule}`, detail:`說明 ${rule}`, recommendation:`中文建議 ${rule}`, location:{url:'https://findings.example/login'}, evidence:{}, cwe:['CWE-693'], refs:['https://owasp.org/x', 'javascript:alert(1)'], tags:[], ...extra})
    const report = (findings: any[], score: number, grade: string) => ({url:'https://findings.example/', finalUrl:'https://findings.example/', host:'findings.example', profile:'passive', checkedAt:new Date().toISOString(), durationMs:100,
      score, grade, riskLevel:'critical', findings, fingerprint:{status:200,title:null,server:null,technologies:[],finalUrl:'https://findings.example/',redirects:0}, warnings:[], limits:{maxProbes:6,probesUsed:0,maxFindings:100}})
    await prisma.visualCheckArtifact.createMany({data:[
      {monitorId:id, viewportLabel:'security-report', checkedAt:new Date(Date.now() - 3600_000), status:1, metrics:report([finding('headers.csp.missing','medium')], 80, 'B')},
      // 最新一份：報告原順序 medium、critical、high —— 畫面要依嚴重度排成 critical、high、medium
      {monitorId:id, viewportLabel:'security-report', checkedAt:new Date(), status:0, metrics:report([finding('headers.csp.missing','medium'), finding('tls.protocol.legacy','critical'), finding('cookies.attributes','high')], 42, 'D')},
    ]})
    const now = new Date()
    await prisma.monitorState.create({data:{monitorId:id, workspaceId:scope.workspaceId, environmentId:scope.environmentId, status:0, ping:42, checkCode:'SCAN_LOW', checkedAt:now, statusChangedAt:now}})

    const login = async (who: Identity) => {
      const context = await browser.newContext({viewport:{width:1280,height:1000}})
      await context.addInitScript('globalThis.__name = (fn) => fn')
      await context.addCookies([...who.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
        {name:'workspace_id',value:String(scope!.workspaceId),url:base}, {name:'environment_id',value:String(scope!.environmentId),url:base}])
      await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
      return context
    }
    const errors: string[] = []
    const context = await login(owner)
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(error.message))

    await page.goto(`${base}/monitors/${id}#security`)
    const panel = page.getByTestId('security-reports-panel')
    await panel.waitFor()
    const rows = panel.getByTestId('security-finding')
    for (let i = 0; i < 50 && await rows.count() !== 3; i++) await page.waitForTimeout(100)
    assert.equal(await rows.count(), 3, 'only the latest report is expanded inline')
    assert.deepEqual(await rows.evaluateAll(items => items.map(item => item.getAttribute('data-severity'))), ['critical', 'high', 'medium'])
    // 英文介面：內建規則換成英文標題；中文原文不出現在面板
    assert.equal((await rows.first().getByTestId('security-finding-title').innerText()).trim(), 'Server still accepts legacy TLS (1.0/1.1)')
    const recommendation = rows.first().getByTestId('security-finding-recommendation')
    assert.equal(await recommendation.isVisible(), false, 'recommendation is collapsed by default')
    await rows.first().locator('summary').click()
    await recommendation.waitFor({state:'visible'})
    assert.match(await recommendation.innerText(), /minimum TLS version to 1\.2/)
    assert.equal(await rows.first().locator('a[href^="javascript:"]').count(), 0, 'non-http references are not linked')
    assert.equal(await rows.first().locator('a[href="https://cwe.mitre.org/data/definitions/693.html"]').count(), 1)
    const panelText = await panel.innerText()
    assert.ok(!/[一-鿿]/.test(panelText), `no Chinese left in the English security panel: ${panelText.match(/.{0,20}[一-鿿].{0,20}/)?.[0]}`)
    // 嚴重度篩選
    await panel.getByTestId('security-findings-severity').selectOption('high')
    for (let i = 0; i < 50 && await rows.count() !== 1; i++) await page.waitForTimeout(100)
    assert.equal(await rows.count(), 1)
    // 分數卡在報告面板之前；#security 錨點捲得到
    const summaryBox = await page.getByTestId('wsa-summary').boundingBox(), panelBox = await panel.boundingBox()
    assert.ok(summaryBox && panelBox && summaryBox.y < panelBox.y, 'score cards sit above the report panel')
    assert.equal(await page.locator('#security').count(), 1)
    await page.locator('#security').evaluate(element => element.scrollIntoView())
    assert.equal(await panel.getByTestId('security-open-history').getAttribute('href'), `/security-scan?monitorId=${id}#scan-history`)
    assert.match(await page.getByTestId('wsa-summary-audit').innerText(), /Not included in this monitor/, 'editor sees the disabled half')
    await page.screenshot({path:'.data/validation-logs/wsa-findings-inline.png', fullPage:false})

    // 安全掃描頁讀 ?monitorId= 預選
    await page.goto(`${base}/security-scan?monitorId=${id}#scan-history`)
    const picker = page.locator('select[aria-label="Security scan monitor"]')
    await picker.waitFor()
    for (let i = 0; i < 50 && await picker.inputValue() !== String(id); i++) await page.waitForTimeout(100)
    assert.equal(await picker.inputValue(), String(id))

    // 列表：分數型監控顯示「Score: 42/100」而不是毫秒
    await page.goto(`${base}/monitors`)
    const ping = page.locator(`a[href="/monitors/${id}"]`).getByTestId('monitor-list-ping')
    await ping.waitFor()
    assert.equal((await ping.innerText()).trim(), 'Score: 42/100')
    assert.equal(await ping.getAttribute('data-ping-kind'), 'score')

    // viewer：DTO 沒有 body，不假設兩半都開——沒有健檢報告就不顯示「未包含」也不顯示空的健檢面板
    const viewerContext = await login(viewer)
    const viewerPage = await viewerContext.newPage()
    viewerPage.on('pageerror', error => errors.push(error.message))
    await viewerPage.goto(`${base}/monitors/${id}`)
    await viewerPage.getByTestId('security-reports-panel').waitFor()
    await viewerPage.getByTestId('security-finding').first().waitFor()
    assert.match(await viewerPage.getByTestId('wsa-summary-security').innerText(), /42\/100/)
    assert.doesNotMatch(await viewerPage.getByTestId('wsa-summary-security').innerText(), /Minimum/, 'threshold is unknown to viewers')
    assert.match(await viewerPage.getByTestId('wsa-summary-audit').innerText(), /No reports yet/)
    assert.equal(await viewerPage.getByRole('heading', {name:'Website audit reports'}).count(), 0, 'no empty audit panel for viewers')
    await viewerContext.close()

    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup([owner, viewer].filter(Boolean) as Identity[], scope ? [scope] : [])
  }
})
