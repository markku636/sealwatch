import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'
import {startDnsServer} from './helpers/dns-server'

// D4：DNS 監控——API 驗證、試跑、排程比對預期值、表單測試查詢與編輯回填
test('dns monitors resolve records and compare expected values', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const dns = await startDnsServer({'app.test': {A:['10.0.0.5'], TXT:['site-verification=abc']}})
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('dns-owner')
    scope = await workspace(identity, 'DNS')
    const base_ = {type:'dns', hostname:'app.test', dnsResolver:'127.0.0.1', port:dns.port, timeout:3}
    const trial = async (extra: Record<string, unknown>) => (await data(await request('/api/v1/monitors/test', 'POST', identity, scope, {name:'t', ...base_, ...extra}))).data
    assert.equal((await request('/api/v1/monitors/test', 'POST', identity, scope, {name:'t', type:'dns'})).status, 400)
    assert.equal((await trial({})).code, 'CHECK_OK')
    assert.equal((await trial({dnsRecordType:'TXT', expectedValue:'site-verification=abc'})).code, 'CHECK_OK')
    assert.equal((await trial({expectedValue:'10.0.0.9'})).code, 'DNS_MISMATCH')
    assert.equal((await trial({dnsResolver:'169.254.169.254'})).code, 'DESTINATION_DENIED')
    assert.equal((await trial({dnsRecordType:'ANY'})).code, 'CONFIG_ERROR')

    const id = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Records', ...base_, interval:3600, active:true, dnsRecordType:'A', expectedValue:'10.0.0.5'}))).data.id
    // 長間隔的新監控首次檢查會被錯開；立即檢查
    await data(await request(`/api/v1/monitors/${id}/check-now`, 'POST', identity, scope))
    let state
    for (let i = 0; i < 80 && !(state = await prisma.monitorState.findUnique({where:{monitorId:id}})); i++) await new Promise(r => setTimeout(r, 250))
    assert.equal(state?.status, 1); assert.equal(state?.checkCode, 'CHECK_OK')

    // 編輯頁回填 resolver／型別／預期值，並可測試查詢
    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${id}/edit`)
    await page.getByTestId('dns-settings').waitFor()
    assert.equal(await page.locator('#dns-resolver').inputValue(), '127.0.0.1')
    assert.equal(await page.getByTestId('dns-expected').inputValue(), '10.0.0.5')
    await page.getByTestId('dns-expected').fill('10.0.0.5, 10.0.0.6')
    await page.getByRole('button', {name:'Test lookup'}).click()
    await page.getByTestId('dns-trial-result').waitFor()
    assert.match(await page.getByTestId('dns-trial-result').innerText(), /DNS_MISMATCH/)
    await page.screenshot({path:'.data/validation-logs/dns-form.png', fullPage:true})
    // 詳情頁顯示「名稱 (型別) @ resolver:連接埠」，不把 resolver 的連接埠接在名稱後面
    await page.goto(`${base}/monitors/${id}`)
    await page.getByTestId('monitor-target').waitFor()
    assert.equal(await page.getByTestId('monitor-target').innerText(), `app.test (A) @ 127.0.0.1:${dns.port}`)
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await dns.close()
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
