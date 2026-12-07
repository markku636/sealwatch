import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,prisma,request,data,type Identity,type Scope} from './helpers/http'

// 儀表板篩選：類型清單不寫死（與 /monitors 共用）、群組在伺服器端篩選全部監控（不是只篩本頁）
test('dashboard type list shows every monitor type and the group filter covers all pages', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('dash-filters'); scope = await workspace(identity, 'Dashboard filters')
    const group = await data(await request('/api/v1/groups', 'POST', identity, scope, {name:'Grouped'}))
    const groupId = group.data?.id ?? group.data?.group?.id
    for (let i = 0; i < 30; i++) await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:`Plain ${String(i).padStart(2,'0')}`, type:'http', url:'http://127.0.0.1:1/', active:false}))
    const grouped = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Zz grouped audit', type:'site-audit', url:'https://grouped.example/', active:false, body:'{}'}))
    await prisma.monitor.update({where:{id:grouped.data.id}, data:{groupId}})
    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage()
    await page.goto(`${base}/dashboard`, {waitUntil:'networkidle'})
    await page.getByText('Plain 00').first().waitFor()
    const types = await page.getByTestId('dashboard-type-filter').locator('option').allInnerTexts()
    assert.ok(types.length > 30, `every type is listed (${types.length})`)
    assert.ok(types.includes('Website Security audit') && types.includes('TCP Port'))
    assert.ok(!types.includes('Website audit') && !types.includes('Security scan'), 'merged types are not listed separately')
    assert.equal(await page.getByText('Zz grouped audit').count(), 0, 'the grouped monitor is on a later page (24 per page)')
    assert.ok(!(await page.getByTestId('dashboard-group-filter').innerText()).includes('this page'))
    await page.getByTestId('monitor-pagination').first().scrollIntoViewIfNeeded()
    await page.screenshot({path:'.data/validation-logs/dashboard-filters.png'})
    await page.getByTestId('dashboard-group-filter').selectOption(String(groupId))
    await page.getByText('Zz grouped audit').first().waitFor()
    assert.match(await page.getByTestId('monitor-pagination').first().innerText(), /Page 1 of 1 · 1 monitors/)
    await page.getByTestId('dashboard-group-filter').selectOption('')
    await page.getByTestId('dashboard-type-filter').selectOption('website-security-audit')
    await page.getByText('Zz grouped audit').first().waitFor()
    assert.equal(await page.getByText('Plain 00').count(), 0)
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
