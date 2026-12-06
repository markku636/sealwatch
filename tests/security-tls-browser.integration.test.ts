import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,type Identity,type Scope} from './helpers/http'

// P7-S4：安全掃描報告顯示 TLS 深度檢查卡（API 以固定報告攔截；實際 API 擋私有網段）。
test('security scan report shows the TLS configuration card', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('security-tls-ui')
    scope = await workspace(identity, 'Security TLS UI')
    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    const report = {url:'https://shop.example/', finalUrl:'https://shop.example/', host:'shop.example', profile:'passive', checkedAt:new Date().toISOString(), durationMs:812,
      score:86, grade:'B', riskLevel:'medium', findings:[{key:'k', rule:'tls.cipher.no-forward-secrecy', category:'tls', severity:'medium', title:'接受不具前向保密的加密套件', detail:'d', recommendation:'r',
        location:{url:'https://shop.example/', host:'shop.example'}, evidence:{}, cwe:['CWE-327'], refs:[], tags:['passive','tls']},
        {key:'v', rule:'vuln.nvd-apache', category:'vulnerabilities', severity:'high', title:'Apache 2.4.49 path traversal', detail:'d', recommendation:'Upgrade Apache',
        location:{url:'https://shop.example/'}, evidence:{knownExploited:true}, cwe:['CWE-22'], refs:[], tags:['vulnerability-db','NVD','known-exploited']}],
      fingerprint:{status:200, title:'Shop', server:'nginx', technologies:['Nuxt'], finalUrl:'https://shop.example/', redirects:0},
      tls:{grade:'B', protocol:'TLSv1.2', cipher:'ECDHE-RSA-AES128-GCM-SHA256', forwardSecrecy:true, tls13:false, legacyProtocols:false, chainComplete:true, trusted:true, keyType:'RSA', keyBits:2048, hstsMaxAge:null},
      warnings:[], limits:{maxProbes:6, probesUsed:0, maxFindings:100}}
    await context.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (!['localhost','127.0.0.1'].includes(url.hostname)) return route.abort()
      if (route.request().method() === 'POST' && url.pathname === '/api/v1/security-scan') return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify({ok:true, data:report})})
      return route.continue()
    })
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/security-scan`, {waitUntil:'networkidle'})
    await page.waitForTimeout(500)
    await page.getByLabel('Target URL').fill('https://shop.example/')
    await page.getByRole('button', {name:/^Scan|Run scan|Start scan/}).first().click()
    const card = page.getByTestId('security-tls-summary')
    await card.waitFor()
    await card.screenshot({path:'.data/validation-logs/security-tls-card.png'})
    const text = await card.innerText()
    assert.match(text, /TLS configuration/)
    assert.match(text, /\bB\b/)
    assert.match(text, /TLSv1\.2/)
    assert.match(text, /ECDHE-RSA-AES128-GCM-SHA256/)
    assert.match(text, /RSA 2048 bits/)
    assert.match(text, /HSTS\s+Not set/)
    // P7-S3：KEV 收錄的弱點有「Known exploited」標記
    assert.ok(await page.getByText('Known exploited').count() >= 1, 'known-exploited badge shown')

    // 回歸：頁面的 t() 舊版用 useNuxtApp().$t（不存在），更新內建規則成功後顯示的是 TypeError
    await page.getByRole('button', {name:'Update built-in rules'}).click()
    await page.getByText(/Built-in rules v.+ updated: \d+ created, \d+ updated\./).waitFor()
    assert.equal(await page.getByText(/is not a function/).count(), 0)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
