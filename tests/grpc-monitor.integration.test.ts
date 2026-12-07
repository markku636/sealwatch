import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'
import {startGrpcHealthServer} from './helpers/grpc-health-server'

// D4：gRPC 健康檢查監控——API 驗證、試跑、排程 UP／NOT_SERVING、列表目標、表單測試連線
test('grpc health monitors check serving status and test from the form', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const {server, port} = await startGrpcHealthServer()
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('grpc-owner'); scope = await workspace(identity, 'gRPC')
    const create = (body: Record<string, unknown>) => request('/api/v1/monitors', 'POST', identity, scope, {name:'Health', type:'grpc', active:false, interval:60, ...body})
    assert.equal((await create({port})).status, 400, 'hostname required')
    assert.equal((await create({hostname:'127.0.0.1'})).status, 400, 'port required')
    assert.equal((await create({hostname:'127.0.0.1', port, grpcServiceName:'two words'})).status, 400, 'service name without spaces')

    const trial = (body: Record<string, unknown>) => request('/api/v1/monitors/test', 'POST', identity, scope, {name:'t', type:'grpc', timeout:5, hostname:'127.0.0.1', port, ...body})
    const ok = (await data(await trial({}))).data
    assert.equal(ok.status, 1, JSON.stringify(ok)); assert.equal(ok.code, 'CHECK_OK')
    assert.equal((await data(await trial({grpcServiceName:'down'}))).data.code, 'GRPC_NOT_SERVING')
    assert.equal((await data(await trial({grpcServiceName:'missing'}))).data.code, 'GRPC_SERVICE_UNKNOWN')

    const id = (await data(await create({hostname:'127.0.0.1', port, grpcServiceName:'api', active:true}))).data.id
    assert.equal((await request(`/api/v1/monitors/${id}`, 'PUT', identity, scope, {grpcServiceName:'bad name'})).status, 400)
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
    assert.equal((await request(`/api/v1/monitors/${id}`, 'PUT', identity, scope, {grpcServiceName:'down'})).status, 200)
    await data(await request(`/api/v1/monitors/${id}/check-now`, 'POST', identity, scope))
    const down = await freshState(up.revision)
    assert.equal(down.status, 0); assert.equal(down.checkCode, 'GRPC_NOT_SERVING')
    // 列表顯示主機與連接埠
    const list = (await data(await request('/api/v1/monitors?limit=50', 'GET', identity, scope))).data
    assert.equal(list.find((row: any) => row.id === id)?.target, `127.0.0.1:${port}`)

    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/add`)
    await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Create Monitor' && !(b as HTMLButtonElement).disabled))
    await page.getByLabel('Monitor type').selectOption('grpc')
    await page.getByTestId('grpc-settings').waitFor()
    await page.getByPlaceholder('My Monitor', {exact:true}).fill('Form gRPC')
    await page.getByPlaceholder('example.com').fill('127.0.0.1')
    await page.getByPlaceholder('443').fill(String(port))
    await page.getByTestId('grpc-service').fill('down')
    await page.getByTestId('grpc-trial').click()
    await page.getByTestId('grpc-trial-result').waitFor()
    assert.match(await page.getByTestId('grpc-trial-result').innerText(), /GRPC_NOT_SERVING|NOT_SERVING/)
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    server.forceShutdown()
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
