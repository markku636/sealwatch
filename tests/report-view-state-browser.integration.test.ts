import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

test('browser restores and shares the report view through the URL', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-view-ui')
    scope = await workspace(identity, 'Report view UI')
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'View target',type:'http',url:'http://127.0.0.1:1/',active:true}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports?sla=99.9&period=7d`)
    await page.getByText('View target').first().waitFor()
    assert.equal(await page.getByLabel('SLA target').inputValue(), '99.9')
    assert.match(await page.getByLabel('Report status').innerText(), /\d+/)

    await page.getByLabel('SLA target').selectOption('95')
    await page.waitForFunction(() => location.search.includes('sla=95'))
    await page.reload()
    await page.waitForFunction(() => (document.querySelector('[aria-label="SLA target"]') as HTMLSelectElement)?.value === '95')
    assert.equal(await page.getByLabel('SLA target').inputValue(), '95')

    await page.getByRole('button', {name:/Reset filters|重設篩選/}).click()
    await page.waitForFunction(() => !location.search.includes('sla='))
    assert.equal(await page.getByLabel('SLA target').inputValue(), '99')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
