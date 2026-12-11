import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium, type Page} from 'playwright'
import {base,user,workspace,cleanup,type Identity,type Scope} from './helpers/http'

// 2026-12-11（計劃書 20261211-1845 P4–P6）：MonitorForm 的型別區塊模組化後，沒有其他整合測試覆蓋到的型別，
// 這裡逐型別走表單、攔截送出的 POST /api/v1/monitors，核對欄位與序列化沒有變。
test('type sections post the same payload as before the modular split', {timeout:240000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('form-sections'); scope = await workspace(identity, 'Form sections')
    const context = await browser.newContext({viewport:{width:1280,height:1300}})
    await context.addInitScript('globalThis.__name = (fn) => fn')
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    let posts: any[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => { if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/v1/monitors') posts.push(JSON.parse(req.postData() || '{}')) })
    const typeSelect = page.getByTestId('monitor-type-select')
    const submit = page.locator('form button[type="submit"]')
    const open = async (type: string, name: string) => {
      posts = []
      await page.goto(`${base}/monitors/add`, {waitUntil:'networkidle'})
      await typeSelect.waitFor()
      await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Create Monitor' && !(b as HTMLButtonElement).disabled))
      await typeSelect.selectOption(type)
      await page.getByTestId('monitor-name').fill(name)
    }
    const posted = async () => {
      for (let i = 0; i < 100 && !posts.length; i++) await page.waitForTimeout(100)
      assert.equal(posts.length, 1, 'one POST was sent')
      return posts[0]
    }
    const noPost = async () => { await page.waitForTimeout(800); assert.equal(posts.length, 0, 'blocked before any request') }

    // visual-diff：欄位 → visualConfig；重複的 viewport 標籤被擋
    await open('visual-diff', 'Visual form')
    await page.locator('input[placeholder="https://example.com"]').fill('https://visual.example/')
    const visual = page.locator('.section-card', {has: page.getByRole('heading', {name: 'Visual diff settings'})})
    await visual.waitFor()
    await visual.locator('input[type=number][min="320"]').first().fill('1280')
    await visual.getByRole('button', {name: '+ Add'}).nth(1).click()
    await visual.locator('input[placeholder="#hero"]').fill('#hero')
    await visual.locator('input[placeholder=".timestamp, #ad"]').fill('.timestamp, #ad')
    await visual.locator('input[type=text]').nth(1).fill('mobile') // 第二個 viewport 標籤改成與第一個相同的 desktop 之前先確認可改
    await visual.locator('input[type=text]').nth(1).fill('desktop')
    await submit.click()
    await visual.locator('[data-form-error]').waitFor()
    assert.match(await visual.locator('[data-form-error]').innerText(), /labels must be unique/)
    await noPost()
    await visual.locator('input[type=text]').nth(1).fill('mobile')
    await submit.click()
    let body = await posted()
    assert.equal(body.type, 'visual-diff')
    assert.equal(body.visualConfig.viewports[0].width, 1280)
    assert.deepEqual(body.visualConfig.viewports.map((v: any) => v.label), ['desktop', 'mobile'])
    assert.deepEqual(body.visualConfig.requiredSelectors, [{selector: '#hero', minCount: 1}])
    assert.deepEqual(body.visualConfig.ignoreSelectors, ['.timestamp', '#ad'])
    assert.equal(body.visualConfig.baselineStrategy, 'manual')
    assert.equal(body.visualConfig.diffThreshold, 0.02)
    assert.equal(body.visualConfig.fullPage, true)
    assert.equal(body.visualConfig.waitForSelector, null)

    // browser-flow：URL 併成 startUrl（不是 url）；JSON 壞掉被擋並顯示錯誤
    await open('browser-flow', 'Flow form')
    await page.locator('input[placeholder="https://example.com"]').fill('https://flow.example/')
    const json = page.getByLabel('Checker JSON configuration')
    await page.getByRole('button', {name: 'Load example'}).click()
    await json.fill('{ not json')
    await submit.click()
    await page.getByTestId('advanced-config').locator('[data-form-error]').waitFor()
    assert.match(await page.getByTestId('advanced-config').locator('[data-form-error]').innerText(), /Invalid JSON config/)
    await noPost()
    await page.getByRole('button', {name: 'Load example'}).click()
    await submit.click()
    body = await posted()
    const flow = JSON.parse(body.body)
    assert.equal(flow.startUrl, 'https://flow.example/')
    assert.equal('url' in flow, false)
    assert.ok(Array.isArray(flow.steps) && flow.steps.length === 2)
    assert.equal(body.url, 'https://flow.example/')

    // 網路群：欄位 → 送出內容
    const host = () => page.locator('input[placeholder="example.com"]')
    await open('snmp', 'Snmp form')
    await page.locator('input[placeholder="public"]').fill('s3cret')
    await page.locator('input[placeholder="1.3.6.1.4.1.9.6.1.101"]').fill('1.3.6.1.2.1.1.1.0')
    await page.locator('input[placeholder="Optional expected value"]').fill('router')
    await submit.click()
    body = await posted()
    assert.equal(body.radiusSecret, 's3cret', 'community goes to the sealed secret field')
    assert.equal(body.snmpOid, '1.3.6.1.2.1.1.1.0')
    assert.equal(body.snmpVersion, '2c')
    assert.equal(body.expectedValue, 'router')

    await open('radius', 'Radius form')
    await host().fill('radius.example')
    const radius = page.locator('.section-card', {has: page.getByRole('heading', {name: 'Radius Settings'})})
    await radius.locator('input[type=text]').nth(0).fill('alice')
    await radius.locator('input[type=password]').nth(0).fill('pw1')
    await radius.locator('input[type=password]').nth(1).fill('shared')
    await radius.locator('input[type=text]').nth(1).fill('called-id')
    await submit.click()
    body = await posted()
    assert.equal(body.radiusUsername, 'alice')
    assert.equal(body.radiusSecret, 'shared', 'shared secret wins over the password field')
    assert.equal(body.radiusCalledStationId, 'called-id')
    assert.equal(body.radiusCallingStationId, undefined)

    await open('grpc-keyword', 'Grpc keyword form')
    await page.locator('input[placeholder="localhost:50051"]').fill('grpc.example:50051')
    await page.locator('input[placeholder="mypackage.MyService"]').fill('pkg.Svc')
    await page.locator('input[placeholder="HealthCheck"]').fill('Check')
    await page.getByText('Enable TLS', {exact: true}).click()
    await submit.click()
    body = await posted()
    assert.equal(body.grpcUrl, 'grpc.example:50051')
    assert.equal(body.grpcServiceName, 'pkg.Svc')
    assert.equal(body.grpcMethod, 'Check')
    assert.equal(body.grpcEnableTls, true)
    assert.equal(body.keyword, null)

    await open('grpc', 'Grpc health form')
    await host().fill('grpc.example')
    await page.getByTestId('grpc-service').fill(' my.Service ')
    await page.getByTestId('grpc-tls').check()
    await page.getByText('Ignore TLS/SSL Certificate').click()
    await submit.click()
    body = await posted()
    assert.equal(body.grpcServiceName, 'my.Service')
    assert.equal(body.grpcEnableTls, true)
    assert.equal(body.ignoreTls, true)

    await open('websocket', 'Websocket form')
    await page.locator('input[placeholder="wss://example.com/socket"]').fill('wss://ws.example/socket')
    await page.getByTestId('ws-message').fill('{"type":"ping"}')
    await page.getByTestId('ws-expect').fill('pong')
    await submit.click()
    body = await posted()
    assert.equal(body.body, '{"type":"ping"}')
    assert.equal(body.keyword, 'pong')
    assert.equal(body.url, 'wss://ws.example/socket')

    await open('dns', 'Dns form')
    await host().fill('dns.example')
    await page.locator('#dns-resolver').fill(' 8.8.8.8 ')
    await page.getByTestId('dns-expected').fill(' 1.2.3.4 ')
    await submit.click()
    body = await posted()
    assert.equal(body.dnsResolver, '8.8.8.8')
    assert.equal(body.port, 53)
    assert.equal(body.dnsRecordType, 'A')
    assert.equal(body.expectedValue, '1.2.3.4')

    await open('tcp', 'Tcp form')
    await host().fill('tcp.example')
    await page.getByTestId('tcp-settings').waitFor()
    await submit.click()
    body = await posted()
    assert.equal(body.hostname, 'tcp.example')
    assert.equal(body.port, 443)

    await open('ping', 'Ping form')
    await host().fill('ping.example')
    await submit.click()
    body = await posted()
    assert.equal(body.hostname, 'ping.example')

    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
