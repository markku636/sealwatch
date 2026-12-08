import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'
import {startWsServer} from './helpers/ws-server'

// D4：WebSocket 監控——API 驗證、試跑（握手、送訊息等回覆）、排程 UP／DOWN、表單測試連線
test('websocket monitors handshake, exchange a message and test from the form', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const {server, port} = await startWsServer()
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('ws-owner'); scope = await workspace(identity, 'WebSocket')
    const url = `ws://127.0.0.1:${port}/echo`
    const create = (body: Record<string, unknown>) => request('/api/v1/monitors', 'POST', identity, scope, {name:'Socket', type:'websocket', active:false, interval:60, ...body})
    assert.equal((await create({url:'https://example.com'})).status, 400, 'ws:// or wss:// required')
    assert.equal((await create({url, body:'x'.repeat(5000)})).status, 400, 'message limit')

    const trial = (body: Record<string, unknown>) => request('/api/v1/monitors/test', 'POST', identity, scope, {name:'t', type:'websocket', timeout:5, ...body})
    const ok = (await data(await trial({url, body:'hi', keyword:'echo:hi'}))).data
    assert.equal(ok.status, 1, JSON.stringify(ok)); assert.equal(ok.code, 'CHECK_OK')
    assert.equal((await data(await trial({url, body:'hi', keyword:'nope', timeout:1}))).data.code, 'WS_KEYWORD_MISSING')
    assert.equal((await data(await trial({url:'ws://169.254.169.254/'}))).data.code, 'DESTINATION_DENIED')

    const id = (await data(await create({url, body:'ping', keyword:'echo:ping', active:true}))).data.id
    // 改成 http 網址會被擋；只改訊息也會檢查大小
    assert.equal((await request(`/api/v1/monitors/${id}`, 'PUT', identity, scope, {url:'http://example.com'})).status, 400)
    assert.equal((await request(`/api/v1/monitors/${id}`, 'PUT', identity, scope, {body:'x'.repeat(5000)})).status, 400)
    const freshState = async (after: bigint | null) => {
      for (let i = 0; i < 80; i++) {
        const state = await prisma.monitorState.findUnique({where:{monitorId:id}})
        if (state && (after === null || state.revision > after)) return state
        await new Promise(r => setTimeout(r, 250))
      }
      throw new Error('no state')
    }
    await data(await request(`/api/v1/monitors/${id}/check-now`, 'POST', identity, scope))
    const up = await freshState(null)
    assert.equal(up.status, 1); assert.equal(up.checkCode, 'CHECK_OK')
    await new Promise(resolve => server.close(resolve))
    await data(await request(`/api/v1/monitors/${id}/check-now`, 'POST', identity, scope))
    const down = await freshState(up.revision)
    assert.equal(down.status, 0); assert.equal(down.checkCode, 'WS_REFUSED')

    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    // 詳情頁：類型名稱
    await page.goto(`${base}/monitors/${id}`)
    // 網址是加密欄位，詳情頁跟 HTTP 監控一樣不顯示；類型名稱要顯示
    await page.locator('span.font-medium', {hasText: /^WebSocket$/}).waitFor()
    // 編輯頁：網址與訊息是加密欄位，欄位留空＝保留；仍可測試連線（伺服器已關 → 拒絕連線）
    await page.goto(`${base}/monitors/${id}/edit`)
    await page.getByTestId('websocket-settings').waitFor()
    assert.equal(await page.getByTestId('ws-message').getAttribute('placeholder'), 'Configured — leave blank to keep')
    for (let attempt = 0; attempt < 5 && !(await page.getByTestId('ws-trial-result').count()); attempt++) {
      await page.getByTestId('ws-trial').click()
      await page.getByTestId('ws-trial-result').waitFor({timeout: 5000}).catch(() => {})
    }
    assert.match(await page.getByTestId('ws-trial-result').innerText(), /WS_REFUSED|refused/i)
    await page.goto(`${base}/monitors/add`)
    await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Create Monitor' && !(b as HTMLButtonElement).disabled))
    await page.getByLabel('Monitor type').selectOption('websocket')
    await page.getByTestId('websocket-settings').waitFor()
    await page.getByPlaceholder('My Monitor', {exact:true}).fill('Form socket')
    await page.getByPlaceholder('wss://example.com/socket').fill(url)
    await page.getByTestId('ws-message').fill('hi')
    await page.getByTestId('ws-expect').fill('echo:hi')
    await page.getByTestId('ws-trial').click()
    await page.getByTestId('ws-trial-result').waitFor()
    assert.match(await page.getByTestId('ws-trial-result').innerText(), /WS_REFUSED|refused/i)
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    server.close()
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
