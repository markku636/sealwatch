import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

test('browser retries a failed first monitor page without reporting fake zeros', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('dashboard-list-retry')
    scope = await workspace(identity, 'Dashboard list retry')
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Retry monitor',type:'http',url:'http://127.0.0.1:1/',active:false}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    let fail = true
    await page.route('**/api/v1/monitors*', async route => {
      const pathname = new URL(route.request().url()).pathname
      if (fail && (pathname === '/api/v1/monitors' || pathname === '/api/v1/monitors/summary')) {
        await route.fulfill({status:500, contentType:'application/json', body:'{}'})
      } else await route.continue()
    })
    await page.goto(`${base}/dashboard`)
    const alert = page.getByRole('alert').last()
    await alert.waitFor()
    assert.equal(await page.getByText(/No monitors yet/).count(), 0, 'a failed load is not reported as an empty workspace')
    assert.equal(await page.getByText(/dashQuickStats|Quick Stats/).count(), 0, 'no fake zero quick stats')
    assert.equal(await page.locator('h2').filter({hasText:/Monitors \(\d+\)/}).count(), 0, 'no fake total count')

    fail = false
    await alert.getByRole('button', {name:/Retry|重試/}).click()
    await page.getByText('Retry monitor').first().waitFor()
    assert.ok(await page.locator('h2').filter({hasText:/Monitors \(1\)/}).count() >= 1, 'the real total returns after retry')
    assert.equal(await alert.count(), 0)
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
