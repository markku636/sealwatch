import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,prisma,request,data,type Identity,type Scope} from './helpers/http'
import {hydrateMonitor} from '../server/utils/monitor-secrets'

// P7-S1：安全掃描頁的同網域爬蟲選項——送出 crawl.maxPages、顯示爬到的頁面與跨頁合併的發現
test('security scan page sends crawl options and shows crawled pages', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('crawl-ui'); scope = await workspace(identity, 'Crawl UI')
    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    let sent: any = null
    const finding = {key:'cookies.secure|https://shop.example/login|', rule:'cookies.secure', category:'cookies', severity:'medium', title:'Cookie without Secure', detail:'', recommendation:'Set Secure',
      location:{url:'https://shop.example/login'}, evidence:{affectedPages:3, pageSamples:'https://shop.example/login\nhttps://shop.example/cart\nhttps://shop.example/account'}, cwe:['CWE-614'], refs:[], tags:['passive']}
    await page.route('**/api/v1/security-scan', async route => {
      sent = route.request().postDataJSON()
      await route.fulfill({status:200, contentType:'application/json', body:JSON.stringify({ok:true, data:{url:'https://shop.example/', finalUrl:'https://shop.example/', host:'shop.example', profile:'passive',
        checkedAt:new Date().toISOString(), durationMs:900, score:82, grade:'B', riskLevel:'medium', authenticated:true, findings:[finding, {...finding, key:'headers.csp.missing|https://shop.example/|', rule:'headers.csp.missing', category:'headers', title:'缺少 Content-Security-Policy', detail:'回應沒有 Content-Security-Policy 標頭。', recommendation:'加入 CSP', evidence:{header:'content-security-policy'}}],
        fingerprint:{status:200,title:'Shop',server:null,technologies:[],finalUrl:'https://shop.example/',redirects:0}, warnings:[], limits:{maxProbes:6,probesUsed:0,maxFindings:100},
        crawl:{maxPages:5, pagesCrawled:4, robotsFound:true, timedOut:false, skipped:{robots:2,error:0,nonHtml:1}, pages:[
          {url:'https://shop.example/', depth:0, status:200, findings:null}, {url:'https://shop.example/login', depth:1, status:200, findings:1},
          {url:'https://shop.example/cart', depth:1, status:200, findings:1}, {url:'https://shop.example/account', depth:2, status:200, findings:1}]},
        surface:{pagesAnalyzed:4, sameSiteHosts:['blog.shop.example'], certificateOnlyNames:['admin.shop.example'],
          thirdParty:[{host:'www.googletagmanager.com', uses:['script']}, {host:'fonts.googleapis.com', uses:['style']}],
          forms:[{page:'https://shop.example/login', action:'https://shop.example/session', method:'post', password:true, fileUpload:false, crossSite:false}],
          scripts:{external:3, crossOrigin:1, withoutIntegrity:['https://www.googletagmanager.com/gtm.js']}}}})})
    })
    await data(await request(`/api/v1/workspaces/${scope.workspaceId}/environments/${scope.environmentId}`, 'PUT', identity, scope, {secrets:{SESSION_COOKIE:'sid=x'}}))
    await page.goto(`${base}/security-scan`, {waitUntil:'networkidle'})
    await page.getByRole('textbox', {name:'Target URL'}).fill('https://shop.example/')
    await page.getByTestId('crawl-enabled').check()
    await page.getByTestId('crawl-pages').fill('5')
    await page.getByTestId('auth-enabled').check()
    await page.getByTestId('auth-secret').locator('option', {hasText:'SESSION_COOKIE'}).waitFor({state:'attached'})
    await page.getByTestId('auth-secret').selectOption('SESSION_COOKIE')
    await page.waitForFunction(() => !(document.querySelector('button.btn-primary[title="Ctrl/Cmd + Enter"]') as HTMLButtonElement)?.disabled)
    await page.locator('button.btn-primary[title="Ctrl/Cmd + Enter"]').click()
    await page.getByTestId('crawl-summary').waitFor()
    assert.deepEqual(sent.crawl, {maxPages:5})
    assert.deepEqual(sent.auth, {header:'cookie', secret:'SESSION_COOKIE'}, 'only the secret name is sent, never its value')
    await page.getByTestId('report-authenticated').waitFor()
    assert.equal(await page.getByTestId('crawl-page').count(), 4)
    assert.match(await page.getByTestId('crawl-summary').innerText(), /Pages scanned: 4 of up to 5/)
    assert.match(await page.getByTestId('crawl-summary').innerText(), /robots\.txt found · skipped 2 by robots, 1 non-HTML, 0 errors/)
    assert.equal((await page.getByTestId('finding-pages').first().innerText()).trim(), '3 pages')
    // 英文介面：內建規則顯示英文標題（掃描器原文是繁中）；沒有對照的規則照原文
    const findingsText = await page.locator('main').innerText()
    assert.match(findingsText, /Content-Security-Policy/)
    assert.ok(!findingsText.includes('缺少 Content-Security-Policy'), 'built-in rule titles are shown in English')
    assert.match(findingsText, /Cookie without Secure/)
    // S5：攻擊面摘要
    const surface = page.getByTestId('attack-surface')
    assert.match(await surface.locator('summary').innerText(), /Attack surface[\s\S]*2 related hosts · 2 third-party domains · 1 forms · 4 pages analysed/)
    await surface.locator('summary').click()
    assert.match(await page.getByTestId('surface-cert-only').innerText(), /admin\.shop\.example[\s\S]*only in certificate/)
    assert.match(await page.getByTestId('surface-third-party').filter({hasText:'fonts'}).innerText(), /fonts\.googleapis\.com[\s\S]*stylesheet/)
    assert.match(await page.getByTestId('surface-form').innerText(), /session[\s\S]*post[\s\S]*password/i)
    assert.match(await surface.innerText(), /1 of 3 scripts load from another origin; 1 without Subresource Integrity/)
    // S11：工單整合——沒設專案時點「Open issue」會打開設定；設好後開預填的 GitLab 新 issue 頁
    const cookieFinding = page.locator('details', {hasText:'Cookie without Secure'}).last()
    await cookieFinding.locator('summary').first().click()
    await cookieFinding.getByTestId('finding-open-issue').click()
    await page.getByTestId('issue-repo').waitFor({state:'visible'})
    await page.getByTestId('issue-repo').fill('http://gitlab.example.com/team/shop')
    await page.getByTestId('issue-repo-save').click()
    assert.match(await page.getByTestId('issue-tracker-settings').innerText(), /https URL of a project/)
    await page.getByTestId('issue-repo').fill('https://gitlab.example.com/team/shop/-/issues')
    await page.getByTestId('issue-repo-save').click()
    // 外部網址在測試裡被擋，所以攔下 window.open 檢查要開的網址
    await page.evaluate(() => { (window as any).__opened = []; window.open = ((url: string) => { (window as any).__opened.push(String(url)); return null }) as any })
    await cookieFinding.getByTestId('finding-open-issue').click()
    const opened = new URL(await page.evaluate(() => (window as any).__opened[0]))
    assert.equal(`${opened.origin}${opened.pathname}`, 'https://gitlab.example.com/team/shop/-/issues/new')
    assert.match(opened.searchParams.get('issue[title]') || '', /^\[MEDIUM\] Cookie without Secure/)
    assert.match(opened.searchParams.get('issue[description]') || '', /CWE-614[\s\S]*https:\/\/shop\.example\/login[\s\S]*Set Secure/)
    assert.equal(await page.evaluate(() => localStorage.getItem('sealwatch.issueRepo')), 'https://gitlab.example.com/team/shop/-/issues')
    // S10：列印／PDF——只印報告：導覽、表單、按鈕隱藏，所有發現展開；印完復原
    await page.evaluate(() => { window.print = () => { (window as any).__printed = true } })
    const closedBefore = await page.locator('.print-report-root details:not([open])').count()
    assert.ok(closedBefore > 0, 'some report sections start collapsed')
    await page.getByTestId('print-report').click()
    assert.equal(await page.evaluate(() => (window as any).__printed), true)
    assert.equal(await page.locator('.print-report-root details:not([open])').count(), 0, 'every section is expanded for printing')
    await page.emulateMedia({media:'print'})
    assert.equal(await page.locator('aside').first().isVisible(), false, 'sidebar is hidden in print')
    assert.equal(await page.getByRole('textbox', {name:'Target URL'}).isVisible(), false, 'scan form is hidden in print')
    assert.equal(await page.getByTestId('share-report').isVisible(), false, 'report buttons are hidden in print')
    assert.equal(await page.locator('.print-report-root').isVisible(), true)
    await page.emulateMedia({media:'screen'})
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('print-report')), false)
    assert.equal(await page.locator('.print-report-root details:not([open])').count(), closedBefore, 'collapsed sections are restored')
    // C11：分享這份報告
    await page.getByTestId('share-report').click()
    const reportLink = page.getByTestId('report-share-link')
    await reportLink.waitFor()
    assert.match(await reportLink.locator('input').inputValue(), /\/share\/[A-Za-z0-9_-]{32}$/)
    // 排程時一起帶爬蟲設定（排程上限 10 頁）
    await page.getByRole('button', {name:'Schedule', exact:true}).click()
    let saved: any = null
    for (let attempt = 0; attempt < 20 && !saved; attempt++) {
      saved = await prisma.monitor.findFirst({where:{workspaceId:scope.workspaceId, type:'website-security-audit'}})
      if (!saved) await page.waitForTimeout(250)
    }
    assert.ok(saved, 'schedule created a monitor')
    assert.deepEqual(JSON.parse(hydrateMonitor(saved).body).security.crawl, {maxPages:5})
    // 沒勾就不送 crawl
    await page.getByTestId('crawl-enabled').uncheck()
    await page.locator('button.btn-primary[title="Ctrl/Cmd + Enter"]').click()
    await page.waitForFunction(() => true)
    await page.waitForTimeout(500)
    assert.equal(sent.crawl, undefined)
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
