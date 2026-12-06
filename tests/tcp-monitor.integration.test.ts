import {test} from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// D4：TCP 連接埠監控——API 驗證、試跑、排程跑出 UP／拒絕連線 DOWN、表單測試連線
test('tcp monitors connect, schedule and test from the form', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const server = net.createServer(socket => socket.end())
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as net.AddressInfo).port
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('tcp-owner')
    scope = await workspace(identity, 'TCP')
    const create = (body: Record<string, unknown>) => request('/api/v1/monitors', 'POST', identity, scope, {name:'Port', type:'tcp', active:false, interval:60, ...body})
    assert.equal((await create({port})).status, 400, 'hostname required')
    assert.equal((await create({hostname:'127.0.0.1'})).status, 400, 'port required')

    const trial = (body: Record<string, unknown>) => request('/api/v1/monitors/test', 'POST', identity, scope, {name:'t', type:'tcp', timeout:5, ...body})
    const ok = (await data(await trial({hostname:'127.0.0.1', port}))).data
    assert.equal(ok.status, 1); assert.equal(ok.code, 'CHECK_OK')
    assert.equal((await data(await trial({hostname:'169.254.169.254', port:80}))).data.code, 'DESTINATION_DENIED')

    const id = (await data(await create({hostname:'127.0.0.1', port, active:true}))).data.id
    const freshState = async (after: bigint | null) => {
      for (let i = 0; i < 80; i++) {
        const state = await prisma.monitorState.findUnique({where:{monitorId:id}})
        if (state && (after === null || state.revision > after)) return state
        await new Promise(r => setTimeout(r, 250))
      }
      throw new Error('no state')
    }
    // 新監控首次檢查會錯開（全套測試時佇列也忙）；立即檢查讓結果可預期
    await data(await request(`/api/v1/monitors/${id}/check-now`, 'POST', identity, scope))
    const up = await freshState(null)
    assert.equal(up.status, 1); assert.equal(up.checkCode, 'CHECK_OK')

    await new Promise(resolve => server.close(resolve))
    await data(await request(`/api/v1/monitors/${id}/check-now`, 'POST', identity, scope))
    const down = await freshState(up.revision)
    assert.equal(down.status, 0); assert.equal(down.checkCode, 'TCP_REFUSED')

    // 表單：選 TCP、填主機與連接埠、測試連線顯示拒絕連線
    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/add`)
    await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Create Monitor' && !(b as HTMLButtonElement).disabled))
    await page.getByLabel('Monitor type').selectOption('tcp')
    assert.equal(await page.locator('option[value=tcp]').textContent().then(text => text?.includes('unsupported')), false)
    await page.getByTestId('tcp-settings').waitFor()
    await page.getByPlaceholder('My Monitor', {exact:true}).fill('Form port')
    await page.getByPlaceholder('example.com').fill('127.0.0.1')
    await page.getByPlaceholder('443').fill(String(port))
    await page.getByRole('button', {name:'Test connection'}).click()
    await page.getByTestId('tcp-trial-result').waitFor()
    assert.match(await page.getByTestId('tcp-trial-result').innerText(), /TCP_REFUSED/)
    await page.screenshot({path:'.data/validation-logs/tcp-form.png', fullPage:true})
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    server.close()
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
