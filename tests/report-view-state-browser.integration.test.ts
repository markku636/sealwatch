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

test('browser normalizes an impossible comparison and clears comparison focus', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-compare-ui')
    scope = await workspace(identity, 'Report compare UI')
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Compare target',type:'http',url:'http://127.0.0.1:1/',active:true}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports?period=7d&compare=7d&focus=declining`)
    await page.getByText('Compare target').first().waitFor()
    assert.equal(await page.getByLabel('Compare with period').inputValue(), 'none', 'same-period comparison is dropped')
    await page.waitForFunction(() => !/(?:compare|focus)=/.test(location.search))
    const focus = page.getByLabel('Report focus')
    assert.equal(await focus.locator('button').first().getAttribute('aria-pressed'), 'true', 'comparison-only focus is cleared')

    await page.getByLabel('Compare with period').selectOption('24h')
    await page.waitForFunction(() => location.search.includes('compare=24h'))
    await focus.getByRole('button').filter({hasText:/Declining|惡化中/}).click()
    await page.waitForFunction(() => location.search.includes('focus=declining'))

    await page.getByRole('button', {name:/Last 24 hours|最近 24 小時/}).click()
    await page.waitForFunction(() => !/(?:compare|focus)=/.test(location.search))
    assert.equal(await page.getByLabel('Compare with period').inputValue(), 'none')
    assert.equal(await focus.locator('button').first().getAttribute('aria-pressed'), 'true')
    assert.equal(await page.locator('table tbody tr.hover-row').count(), 1, 'rows are restored')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser copies the current report view and restores it in a new tab', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-copy-ui')
    scope = await workspace(identity, 'Report copy UI')
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Copy target',type:'http',url:'http://127.0.0.1:1/',active:true}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.grantPermissions(['clipboard-read','clipboard-write'])
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports`)
    await page.getByText('Copy target').first().waitFor()
    await page.getByRole('button', {name:/Last 24 hours|最近 24 小時/}).click()
    await page.waitForFunction(() => location.search.includes('period=24h'))
    await page.getByRole('button', {name:/Copy link|複製連結/}).click()
    await page.getByText(/Link copied|連結已複製/).waitFor()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    assert.ok(copied.startsWith(base), 'copied link is absolute')
    assert.match(copied, /period=24h/)

    const shared = await context.newPage()
    await shared.goto(copied)
    await shared.getByText('Copy target').first().waitFor()
    assert.equal(await shared.locator('button[aria-pressed="true"]').filter({hasText:/Last 24 hours|最近 24 小時/}).count(), 1, 'shared link restores the period')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser reports a failed clipboard write instead of claiming success', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-copy-fail')
    scope = await workspace(identity, 'Report copy fail')
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Copy fail target',type:'http',url:'http://127.0.0.1:1/',active:true}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(`Object.defineProperty(navigator, 'clipboard', {value:{writeText:() => Promise.reject(new Error('denied'))}})`)
    await page.goto(`${base}/reports`)
    await page.getByText('Copy fail target').first().waitFor()
    await page.getByRole('button', {name:/Copy link|複製連結/}).click()
    await page.getByRole('alert').last().waitFor()
    assert.equal(await page.getByText(/Link copied|連結已複製/).count(), 0, 'no success message on a failed copy')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
