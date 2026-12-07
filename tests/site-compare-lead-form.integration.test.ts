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
