import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser switches monitor list density and shows last check', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('density-ui')
    scope = await workspace(identity, 'Density UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Density target',type:'http',url:'http://127.0.0.1:1/health',active:true}))
    const checkedAt = new Date(Date.now()-120000)
    await prisma.monitorState.create({data:{
      monitorId:monitor.data.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId,
      status:0, ping:5, checkCode:'CONNECTION_REFUSED', checkedAt, statusChangedAt:checkedAt,
    }})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors`)
    await page.getByText('Density target').first().waitFor()

    const card = page.locator('a[href="/monitors/' + monitor.data.id + '"]')
    assert.match(await card.innerText(), /Last check:\s*\d+m ago|Last check:\s*just now/)
    assert.match(await card.innerText(), /CONNECTION_REFUSED/)
    assert.equal(await page.locator('[data-density]').getAttribute('data-density'), 'comfortable')

    await page.getByLabel('Compact monitor list').click()
    assert.equal(await page.locator('[data-density]').getAttribute('data-density'), 'compact')
    assert.equal(await card.getByText('http://127.0.0.1:1/health').count(), 0, 'compact hides the URL line')

    await page.reload()
    await page.waitForFunction(() => document.querySelector('[data-density]')?.getAttribute('data-density') === 'compact')
    assert.equal(await page.locator('[data-density]').getAttribute('data-density'), 'compact', 'density persists after reload')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
