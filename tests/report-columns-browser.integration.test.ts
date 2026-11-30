import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

test('browser hides report columns and keeps the choice in the URL', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-columns-ui')
    scope = await workspace(identity, 'Report columns UI')
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Columns target',type:'http',url:'http://127.0.0.1:1/',active:true}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports`)
    await page.getByText('Columns target').first().waitFor()

    const headers = page.locator('table thead th')
    const before = await headers.count()
    await page.getByLabel('Columns', {exact:true}).click()
    await page.getByLabel('Column Type').uncheck()
    await page.getByLabel('Column Coverage').uncheck()
    await page.waitForFunction(expected => document.querySelectorAll('table thead th').length === expected, before - 2)
    const after = await headers.count()
    assert.equal(after, before - 2)
    const colspan = await page.locator('tbody td[colspan]').first().getAttribute('colspan')
    assert.equal(Number(colspan), after, 'group row spans only visible columns')

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.doesNotMatch(csv, /"Type"/)
    assert.doesNotMatch(csv, /"Coverage"/)

    await page.reload()
    await page.waitForFunction(expected => document.querySelectorAll('table thead th').length === expected, after)
    assert.equal(await headers.count(), after, 'column choice survives reload')
    await page.getByRole('button', {name:/Reset filters|重設篩選/}).click()
    await page.waitForFunction(expected => document.querySelectorAll('table thead th').length === expected, before)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser only offers comparison columns while comparing', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-compare-columns')
    scope = await workspace(identity, 'Report compare columns')
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Compare columns target',type:'http',url:'http://127.0.0.1:1/',active:false}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports`)
    await page.getByText('Compare columns target').first().waitFor()
    await page.getByLabel('Columns', {exact:true}).click()
    assert.equal(await page.getByLabel('Column Change').isVisible(), false, 'Change is absent without a comparison')
    assert.equal(await page.getByLabel('Column Response change').isVisible(), false, 'Response change is absent without a comparison')

    await page.getByLabel('Compare with period').selectOption('24h')
    await page.waitForFunction(() => location.search.includes('compare=24h'))
    assert.equal(await page.getByLabel('Column Change').isVisible(), true)
    assert.equal(await page.getByLabel('Column Response change').isVisible(), true)
    assert.equal(await page.getByLabel('Column Response change').isChecked(), true, 'comparison columns are selected by default')
    await page.getByLabel('Column Type').uncheck()
    await page.waitForFunction(() => location.search.includes('cols='))
    assert.match((await page.locator('thead th').allInnerTexts()).join('|'), /Response change|回應變化/)

    await page.getByLabel('Compare with period').selectOption('none')
    await page.waitForFunction(() => !new URLSearchParams(location.search).has('compare'))
    assert.equal(await page.getByLabel('Column Response change').isVisible(), false, 'comparison columns are hidden again')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser keeps Monitor when only Compare is selected without comparison', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-lone-compare')
    scope = await workspace(identity, 'Report lone compare')
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Lone compare target',type:'http',url:'http://127.0.0.1:1/',active:true}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports?cols=compare`)
    await page.getByText('Lone compare target').first().waitFor()
    assert.equal(await page.locator('table thead th').count(), 1, 'a Monitor column is always present')
    assert.match(await page.locator('table thead th').first().innerText(), /Monitor|監測器/)
    await page.waitForFunction(() => location.search.includes('cols=name'))

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.match(csv, /Lone compare target/)
    assert.ok(csv.trim().split('\n').length >= 2, 'CSV is not empty')

    await page.reload()
    await page.waitForFunction(() => document.querySelectorAll('table thead th').length === 1)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
