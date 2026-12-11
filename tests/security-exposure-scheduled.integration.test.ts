import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// I5：WSA 表單的「檢查敏感路徑是否公開」預設關、勾選後存進 security.exposure；排程報告記了 OWNERSHIP_* 時詳情頁提示
test('scheduled exposure probing: opt-in checkbox saves the config and the detail page explains skipped probes', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('wsa-exposure'); scope = await workspace(identity, 'WSA exposure')
    const context = await browser.newContext({viewport:{width:1280,height:1100}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/add?type=website-security-audit`, {waitUntil:'networkidle'})
    await page.getByTestId('audit-example-fill').click()
    await page.getByTestId('wsa-security-settings').waitFor()
    const exposure = page.getByTestId('wsa-security-exposure')
    assert.equal(await exposure.isChecked(), false, 'off by default')
    assert.match(await page.getByTestId('wsa-security-exposure-help').innerText(), /verified[\s\S]*6 HEAD requests every 24 hours/)
    await exposure.check()
    await page.locator('form button[type="submit"]').click()
    await page.waitForURL(url => /\/monitors\/\d+$/.test(url.pathname), {timeout:20000})
    const id = Number(new URL(page.url()).pathname.split('/').pop())
    const body = JSON.parse((await data(await request(`/api/v1/monitors/${id}`, 'GET', identity, scope))).data.body)
    assert.deepEqual(body.security.exposure, {enabled:true})

    // 排程報告：擁有權驗證已到期 → 詳情頁的安全報告面板提示
    await prisma.visualCheckArtifact.create({data:{monitorId:id, viewportLabel:'security-report', status:1, metrics:{
      url:'https://esim.226network.com/', finalUrl:'https://esim.226network.com/', host:'esim.226network.com', profile:'passive', checkedAt:new Date().toISOString(), durationMs:1,
      score:90, grade:'A', riskLevel:'low', findings:[], fingerprint:{status:200, title:null, server:null, technologies:[], finalUrl:'https://esim.226network.com/', redirects:0},
      warnings:['EXPOSURE_SKIPPED: 被動模式不送出探測請求（需驗證擁有權）', 'OWNERSHIP_EXPIRED: 擁有權驗證已超過 90 天'], limits:{maxProbes:6, probesUsed:0, maxFindings:100}}}})
    await page.reload({waitUntil:'networkidle'})
    await page.getByTestId('security-ownership-notice').waitFor({timeout:20000})
    assert.match(await page.getByTestId('security-ownership-notice').innerText(), /Ownership verification expired/)
    await page.screenshot({path:'.data/validation-logs/security-exposure-notice.png', fullPage:true})

    // 勾掉後存檔：exposure 從設定移除
    await page.goto(`${base}/monitors/${id}/edit`, {waitUntil:'networkidle'})
    await page.getByTestId('wsa-security-exposure').uncheck()
    await page.locator('form button[type="submit"]').click()
    // 編輯頁存檔後回監控列表（新增才進詳情頁）
    await page.waitForURL(url => url.pathname === '/monitors', {timeout:20000})
    const after = JSON.parse((await data(await request(`/api/v1/monitors/${id}`, 'GET', identity, scope))).data.body)
    assert.equal(after.security.exposure, undefined)
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
