import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

// 監控列表顯示 TCP／DNS 目標；HTTP 的 URL（加密的請求設定）仍不回傳
test('monitor list shows tcp and dns targets but never http urls', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('list-target'); scope = await workspace(identity, 'List target')
    const create = async (body: Record<string, unknown>) => (await data(await request('/api/v1/monitors', 'POST', identity, scope, {active:false, ...body}))).data.id
    const tcp = await create({name:'DB port', type:'tcp', hostname:'db.internal', port:5432})
    const dns = await create({name:'MX record', type:'dns', hostname:'example.com', dnsRecordType:'MX', dnsResolver:'1.1.1.1', port:53})
    const http = await create({name:'Web', type:'http', url:'https://secret.example.com/?token=SECRET-LIST'})
    const response = await request('/api/v1/monitors?limit=50', 'GET', identity, scope)
    const text = await response.clone().text()
    const list = (await data(response)).data
    const byId = (id: number) => list.find((row: any) => row.id === id)
    assert.equal(byId(tcp).target, 'db.internal:5432')
    assert.equal(byId(dns).target, 'example.com (MX) @ 1.1.1.1')
    assert.equal('target' in byId(http), false)
    assert.equal(text.includes('SECRET-LIST') || text.includes('secret.example.com'), false, 'http url is not exposed')
    assert.equal('hostname' in byId(tcp), false, 'raw fields are not added to the DTO')

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage()
    await page.goto(`${base}/monitors`)
    await page.getByTestId('monitor-list-target').first().waitFor()
    const targets = await page.getByTestId('monitor-list-target').allInnerTexts()
    assert.deepEqual(targets.map(t => t.trim()).sort(), ['db.internal:5432', 'example.com (MX) @ 1.1.1.1'])
    await context.close()
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
