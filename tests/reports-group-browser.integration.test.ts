import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

test('browser groups the availability report by monitor group', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('reports-groups-ui')
    scope = await workspace(identity, 'Reports groups UI')
    const alpha = await data(await request('/api/v1/groups', 'POST', identity, scope, {name:'Alpha group'}))
    const beta = await data(await request('/api/v1/groups', 'POST', identity, scope, {name:'Beta group'}))
    const first = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Grouped first',type:'http',url:'http://127.0.0.1:1/',active:true}))
    const second = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Grouped second',type:'http',url:'http://127.0.0.1:2/',active:true}))
    await data(await request('/api/v1/groups/move', 'POST', identity, scope, {monitorIds:[first.data.id], groupId:alpha.data.id}))
    await data(await request('/api/v1/groups/move', 'POST', identity, scope, {monitorIds:[second.data.id], groupId:beta.data.id}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports`)

    await page.getByRole('button', {name:/Toggle group Alpha group/}).waitFor()
    assert.equal(await page.getByText('Grouped first').count(), 1)
    assert.equal(await page.getByText('Grouped second').count(), 1)
    await page.getByRole('button', {name:/Toggle group Beta group/}).click()
    assert.equal(await page.getByText('Grouped second').isVisible(), false, 'collapsing a group hides its rows')

    await page.getByLabel('Filter report by group').selectOption(String(alpha.data.id))
    await page.getByRole('button', {name:/Toggle group Alpha group/}).waitFor()
    assert.equal(await page.getByText('Grouped second').count(), 0, 'group filter limits the report')
    assert.equal(await page.getByText('Grouped first').count(), 1)

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.match(csv, /"Group"/)
    assert.match(csv, /Alpha group/)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
