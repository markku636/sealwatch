import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

// C8：兩站比較監控的「競品模式」在表單上可設定、可還原
test('site-compare form saves and restores the competitor (lead) mode', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('cmp-lead'); scope = await workspace(identity, 'Compare lead')
    const created = await data(await request('/api/v1/monitors', 'POST', identity, scope, {
      name:'Mine vs rival', type:'site-compare', url:'https://mine.example/', active:false, body:JSON.stringify({urlA:'https://mine.example/', urlB:'https://rival.example/', minScore:60}),
    }))
    const id = created.data.id
    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage()
    await page.goto(`${base}/monitors/${id}/edit`, {waitUntil:'networkidle'})
    await page.getByTestId('compare-mode').selectOption('lead')
    await page.getByTestId('compare-lead-margin').fill('5')
    assert.match(await page.locator('form').innerText(), /Site B scoring low never turns this monitor red/)
    await page.locator('form button[type="submit"]').click()
    await page.waitForURL(url => !url.pathname.endsWith('/edit'), {timeout:15000})
    const body = JSON.parse((await data(await request(`/api/v1/monitors/${id}`, 'GET', identity, scope))).data.body)
    assert.equal(body.mode, 'lead')
    assert.equal(body.leadMargin, 5)
    assert.equal(body.urlB, 'https://rival.example/')
    // 重新打開表單會還原
    // 儲存後頁面可能還有輪詢／socket，等元素而不是 networkidle
    await page.goto(`${base}/monitors/${id}/edit`, {waitUntil:'domcontentloaded'})
    await page.waitForFunction(() => (document.querySelector('[data-testid="compare-mode"]') as HTMLSelectElement | null)?.value === 'lead', null, {timeout:20000})
    assert.equal(await page.getByTestId('compare-mode').inputValue(), 'lead')
    assert.equal(await page.getByTestId('compare-lead-margin').inputValue(), '5')
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})

// 網站健檢／兩站比較：「使用範例」與網站健檢設定表單（同步寫回 JSON 設定）
test('site-audit form fills the esim example and syncs the settings form with the JSON config', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('audit-form'); scope = await workspace(identity, 'Audit form')
    const created = await data(await request('/api/v1/monitors', 'POST', identity, scope, { name:'Audit form test', type:'site-audit', url:'https://placeholder.example/', active:false, body:JSON.stringify({minScore:60}) }))
    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage()
    await page.goto(`${base}/monitors/${created.data.id}/edit`, {waitUntil:'networkidle'})
    await page.getByTestId('audit-example-fill').click()
    const json = page.getByLabel('Checker JSON configuration')
    await page.waitForFunction(() => (document.querySelector('[aria-label="Checker JSON configuration"]') as HTMLTextAreaElement)?.value.includes('"crawl"'))
    // site-audit 已合併成 Website Security audit：建立時轉換，範例帶健檢＋安全掃描兩半
    assert.deepEqual(JSON.parse(await json.inputValue()), {audit:{minScore:60, checks:{tls:true, dns:true, headers:true, meta:true, links:true, crawl:true}}, security:{minScore:60, failOn:'high', alertOnNew:true}})
    // 表單改分數、關掉 DNS → JSON 跟著變
    await page.getByTestId('site-audit-min-score').fill('75')
    await page.getByTestId('site-audit-min-score').blur()
    await page.getByTestId('site-audit-check-dns').uncheck()
    const config = JSON.parse(await json.inputValue())
    assert.equal(config.audit.minScore, 75)
    assert.equal(config.audit.checks.dns, false)
    await page.locator('form button[type="submit"]').click()
    await page.waitForURL(url => !url.pathname.endsWith('/edit'), {timeout:15000})
    const saved = (await data(await request(`/api/v1/monitors/${created.data.id}`, 'GET', identity, scope))).data
    assert.equal(saved.interval, 86400)
    assert.equal(saved.type, 'website-security-audit')
    assert.equal(JSON.parse(saved.body).audit.checks.dns, false)
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
