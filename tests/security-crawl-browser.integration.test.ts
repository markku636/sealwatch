import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,type Identity,type Scope} from './helpers/http'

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
        checkedAt:new Date().toISOString(), durationMs:900, score:82, grade:'B', riskLevel:'medium', findings:[finding],
        fingerprint:{status:200,title:'Shop',server:null,technologies:[],finalUrl:'https://shop.example/',redirects:0}, warnings:[], limits:{maxProbes:6,probesUsed:0,maxFindings:100},
        crawl:{maxPages:5, pagesCrawled:4, robotsFound:true, timedOut:false, skipped:{robots:2,error:0,nonHtml:1}, pages:[
          {url:'https://shop.example/', depth:0, status:200, findings:null}, {url:'https://shop.example/login', depth:1, status:200, findings:1},
          {url:'https://shop.example/cart', depth:1, status:200, findings:1}, {url:'https://shop.example/account', depth:2, status:200, findings:1}]}}})})
    })
    await page.goto(`${base}/security-scan`, {waitUntil:'networkidle'})
    await page.getByRole('textbox', {name:'Target URL'}).fill('https://shop.example/')
    await page.getByTestId('crawl-enabled').check()
    await page.getByTestId('crawl-pages').fill('5')
    await page.waitForFunction(() => !(document.querySelector('button.btn-primary[title="Ctrl/Cmd + Enter"]') as HTMLButtonElement)?.disabled)
    await page.locator('button.btn-primary[title="Ctrl/Cmd + Enter"]').click()
    await page.getByTestId('crawl-summary').waitFor()
    assert.deepEqual(sent.crawl, {maxPages:5})
    assert.equal(await page.getByTestId('crawl-page').count(), 4)
    assert.match(await page.getByTestId('crawl-summary').innerText(), /Pages scanned: 4 of up to 5/)
    assert.match(await page.getByTestId('crawl-summary').innerText(), /robots\.txt found · skipped 2 by robots, 1 non-HTML, 0 errors/)
    assert.equal((await page.getByTestId('finding-pages').first().innerText()).trim(), '3 pages')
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
