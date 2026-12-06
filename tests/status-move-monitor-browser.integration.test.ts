import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

// P9-U6：狀態頁編輯器——監控跨群組搬移（含空群組）、儲存後重新整理仍在新群組
test('status page editor moves a monitor to another (empty) group and saves', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('status-move')
    scope = await workspace(identity, 'Status move')
    const ids: number[] = []
    for (const name of ['Move Alpha', 'Move Beta']) ids.push((await data(await request('/api/v1/monitors', 'POST', identity, scope, {name, type:'push', active:false}))).data.id)
    const slug = 'move-' + Date.now()
    await data(await request('/api/v1/status-pages', 'POST', identity, scope, {slug, title:'Move page'}))
    await data(await request(`/api/v1/status-pages/${slug}`, 'PUT', identity, scope, {publicGroupList: [
      {id: 0, name: 'Services', monitorList: ids.map(id => ({id}))},
      {id: 0, name: 'Empty group', monitorList: []},
    ]}))

    const context = await browser.newContext({viewport:{width:1440,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/status/${slug}`)
    await page.getByRole('button', {name:/Edit Mode/}).click()
    // 空群組也有放置區（可以拖進去）
    const emptyZone = page.getByTestId('group-drop-1')
    await emptyZone.waitFor()
    assert.ok(((await emptyZone.boundingBox())?.height || 0) >= 40, 'empty group keeps a drop zone')
    assert.match(await emptyZone.innerText(), /drag monitors here/)

    // 鍵盤可用的「移到…」：Beta 移到空群組
    const betaMove = page.getByRole('combobox', {name:'Move Move Beta to group'})
    await betaMove.selectOption({label:'Empty group'})
    await page.getByTestId('group-drop-1').getByText('Move Beta').waitFor()
    assert.equal(await page.getByTestId('group-drop-0').getByText('Move Beta').count(), 0)
    await page.screenshot({path:'.data/validation-logs/status-move-monitor.png'})

    const saved = page.waitForResponse(r => new URL(r.url()).pathname === `/api/v1/status-pages/${slug}` && r.request().method() === 'PUT')
    await page.getByRole('button', {name:'Save', exact:true}).click()
    assert.equal((await saved).status(), 200)

    const after = await data(await request(`/api/v1/status-pages/${slug}/monitors?no_pagination=true`, 'GET', identity, scope))
    const groups = Object.fromEntries((after.data.publicGroupList as any[]).map(g => [g.name, g.monitorList.map((m: any) => m.name)]))
    assert.deepEqual(groups, {'Services': ['Move Alpha'], 'Empty group': ['Move Beta']})
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
