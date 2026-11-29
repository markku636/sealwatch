import {test} from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

const requestSource = (origin: string) => `meta {
  name: Editor Bruno
  type: http
}

get {
  url: ${origin}/health
  body: none
  auth: none
}

assert {
  res.status: eq 200
}
`

test('browser edits a Bruno request with the tabbed editor, saves and tests it', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined, monitorId: number | undefined, hits = 0
  const fixture = http.createServer(async (req, res) => {
    hits++
    res.setHeader('content-type', 'application/json')
    res.setHeader('x-fixture', 'ready')
    res.end(JSON.stringify({ok: true, path: req.url}))
  })
  await new Promise<void>(r => fixture.listen(0, '127.0.0.1', r))
  const origin = `http://127.0.0.1:${(fixture.address() as any).port}`
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('bruno-editor-browser')
    scope = await workspace(identity, 'Bruno Editor Browser')
    const created = await data(await request('/api/v1/monitors', 'POST', identity, scope, {
      type: 'bruno', name: 'Editor Bruno', active: false, body: requestSource(origin),
    }))
    monitorId = created.data.id

    const context = await browser.newContext({viewport:{width:1440,height:1100}, permissions:['clipboard-read','clipboard-write']})
    const cookies = identity.cookie.split('; ').map(part => { const index = part.indexOf('='); return {name:part.slice(0,index),value:part.slice(index+1),url:base} })
    await context.addCookies([...cookies,
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))

    await page.goto(`${base}/monitors/${monitorId}/edit`)
    // UI editor is the default view now.
    await page.getByRole('tab', {name:/Params/}).waitFor()
    await page.getByText(/Environment: default/).waitFor()
    const firstTab = page.getByRole('tab', {name:/Params/})
    await firstTab.focus()
    await firstTab.press('ArrowRight')
    assert.equal(await page.getByRole('tab', {name:/Body/}).getAttribute('aria-selected'), 'true', 'ArrowRight moves to the next tab')
    await page.getByRole('tab', {name:/Body/}).press('ArrowLeft')
    assert.equal(await firstTab.getAttribute('aria-selected'), 'true', 'ArrowLeft returns to the previous tab')
    await page.getByRole('button', {name:'Raw (.bru)', exact:true}).click()
    const raw = page.locator('textarea.font-mono').first()
    assert.match(await raw.inputValue(), /res\.status: eq 200/, 'existing .bru source must be visible to editors')
    assert.match(await raw.inputValue(), new RegExp(origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))

    await page.getByRole('button', {name:'UI editor', exact:true}).click()
    await page.getByRole('tab', {name:/Params/}).waitFor()
    await page.getByRole('button', {name:'+ Add parameter', exact:true}).click()
    await page.getByPlaceholder('Name').last().fill('token')
    await page.getByPlaceholder('Value').last().fill('demo')

    await page.getByRole('button', {name:'Bulk Edit', exact:true}).click()
    const bulk = page.locator('textarea[placeholder="name: value"]')
    assert.match(await bulk.inputValue(), /token: demo/)
    await bulk.fill('token: demo2\n~off: no\nbroken line\n: empty')
    await page.getByText(/Skipped lines 3, 4/).waitFor()
    await page.getByRole('button', {name:'Table Edit', exact:true}).click()
    const paramTable = page.locator('table.bruno-table').first()
    assert.equal(await paramTable.getByPlaceholder('Name').count(), 2, 'malformed bulk lines are not silently added as rows')
    assert.equal(await paramTable.getByPlaceholder('Name').first().inputValue(), 'token')
    assert.equal(await paramTable.getByPlaceholder('Value').first().inputValue(), 'demo2')
    await page.getByRole('button', {name:'+ Add parameter', exact:true}).click()
    await page.getByPlaceholder('Name').last().fill('token')
    await page.getByText(/Duplicate parameters: token/).waitFor()
    await page.getByRole('button', {name:'Remove parameter'}).last().click()
    assert.equal(await page.getByText(/Duplicate parameters/).count(), 0)

    await page.getByRole('tab', {name:/Headers/}).click()
    await page.getByRole('button', {name:'+ Add header', exact:true}).click()
    await page.getByPlaceholder('Name').last().fill('X-Demo')
    await page.getByPlaceholder('Value').last().fill('abc')

    await page.getByRole('tab', {name:/Body/}).click()
    await page.getByLabel('Body mode').selectOption('json')
    const jsonBody = page.locator('textarea[placeholder="{ }"]')
    await jsonBody.fill('{bad')
    await page.getByText(/JSON body is invalid/).waitFor()
    await jsonBody.fill('{"token": {{TOKEN}}}')
    assert.equal(await page.getByText(/JSON body is invalid/).count(), 0, 'placeholders must not be flagged as invalid JSON')
    await page.getByLabel('Body mode').selectOption('none')

    await page.getByRole('tab', {name:/Vars/}).click()
    await page.getByRole('button', {name:'Edit environment variables', exact:true}).last().click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    assert.match(await dialog.innerText(), /environment/i)
    await dialog.getByPlaceholder('VARIABLE_NAME').first().fill('EDITOR_VAR')
    await dialog.getByPlaceholder('value', {exact:true}).first().fill('from-editor')
    await dialog.getByRole('button', {name:/Save/i}).first().click()
    await dialog.getByText(/reschedul/i).waitFor()
    await dialog.getByRole('button', {name:'Close', exact:true}).first().click()
    await dialog.waitFor({state:'hidden'})

    await page.getByRole('tab', {name:/Vars/}).click()
    await page.getByText('{{EDITOR_VAR}}').waitFor()
    const varFilter = page.getByLabel('Filter environment variables')
    await varFilter.fill('EDITOR')
    assert.equal(await page.getByText('{{EDITOR_VAR}}').count(), 1)
    await varFilter.fill('no-such-variable')
    assert.equal(await page.getByText('{{EDITOR_VAR}}').count(), 0, 'the variable list is filterable')
    await varFilter.fill('')
    await page.getByRole('button', {name:'Bulk Edit', exact:true}).click()
    const varsBulk = page.locator('textarea[placeholder="name: value"]')
    await varsBulk.fill('BULK_VAR: yes')
    await page.getByRole('button', {name:'Table Edit', exact:true}).click()
    assert.equal(await page.getByPlaceholder('Name').last().inputValue(), 'BULK_VAR', 'Vars bulk edit writes back to the table')
    await page.getByRole('button', {name:'+ Add variable', exact:true}).click()
    const varValue = page.locator('table.bruno-table input[placeholder="Value"]').first()
    await varValue.click()
    await page.getByRole('button', {name:'Insert', exact:true}).first().click()
    assert.match(await varValue.inputValue(), /\{\{EDITOR_VAR\}\}/)

    await page.getByRole('tab', {name:/Params/}).click()
    const urlField = page.getByPlaceholder('https://example.com/health', {exact:true})
    await urlField.click()
    await urlField.press('End')
    await urlField.type('{{ED')
    await page.getByRole('option', {name:/EDITOR_VAR/}).click()
    assert.match(await urlField.inputValue(), /\{\{EDITOR_VAR\}\}$/)
    await urlField.fill((await urlField.inputValue()).replace('{{EDITOR_VAR}}', ''))

    await page.getByRole('tab', {name:/Assert/}).click()
    assert.ok((await page.locator('select.bruno-cell').count()) > 0, 'assertion operator selector is rendered')
    await page.getByText(/Value format:/).waitFor()
    assert.equal(await page.locator('#bruno-assertion-expressions option').count(), 6)
    assert.equal(await page.locator('input[placeholder="res.status"]').first().getAttribute('list'), 'bruno-assertion-expressions')
    const operatorSelect = page.locator('select.bruno-cell').first()
    await operatorSelect.selectOption('between')
    assert.equal(await page.getByPlaceholder('200 299').count(), 1, 'between shows its min max format')
    await operatorSelect.selectOption('in')
    assert.equal(await page.getByPlaceholder('[200, 201]').count(), 1, 'in shows a JSON array example')
    await operatorSelect.selectOption('eq')
    await page.getByLabel('Quick add assertion').selectOption('responseTime')
    const newAssertRow = page.locator('table.bruno-table tbody tr').last()
    assert.equal(await newAssertRow.getByPlaceholder('res.status').inputValue(), 'res.responseTime')
    assert.equal(await newAssertRow.locator('select').inputValue(), 'lt')
    assert.equal(await newAssertRow.getByPlaceholder('Value').inputValue(), '1000', 'a preset fills expression, operator and value')

    await page.getByRole('tab', {name:/Auth/}).click()
    await page.getByLabel('Auth mode').selectOption('basic')
    assert.equal(await page.getByLabel('Password').getAttribute('type'), 'password', 'basic password must be masked by default')
    await page.getByLabel('Auth mode').selectOption('bearer')
    const tokenField = page.getByLabel('Token')
    assert.equal(await tokenField.getAttribute('type'), 'password', 'bearer token must be masked by default')
    await page.getByLabel('Show credentials').check()
    assert.equal(await tokenField.getAttribute('type'), 'text', 'the reveal toggle unmasks credentials')
    await tokenField.fill('demo-token')
    await page.getByLabel('Show credentials').uncheck()
    assert.equal(await tokenField.getAttribute('type'), 'password')
    assert.equal(await tokenField.inputValue(), 'demo-token', 're-hiding keeps the value')
    await page.getByRole('tab', {name:/Docs/}).click()
    await page.getByLabel('Docs').fill('# Demo doc')

    await page.getByRole('button', {name:'Raw (.bru)', exact:true}).click()
    await page.waitForFunction(() => (document.querySelector('textarea.font-mono') as HTMLTextAreaElement | null)?.value?.includes('X-Demo'))
    const edited = await raw.inputValue()
    assert.match(edited, /token: demo2/)
    assert.match(edited, /~off: no/)
    assert.match(edited, /X-Demo: abc/)
    assert.match(edited, /auth: bearer/)
    assert.match(edited, /token: demo-token/)
    assert.match(edited, /# Demo doc/)
    await page.getByRole('button', {name:'Copy .bru', exact:true}).click()
    await page.getByText('Copied', {exact:true}).waitFor()
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), edited)
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:'Download .bru', exact:true}).click()
    assert.match((await downloadPromise).suggestedFilename(), /\.bru$/)

    await page.getByRole('button', {name:'UI editor', exact:true}).click()
    await page.getByRole('tab', {name:/Params/}).waitFor()
    await page.getByRole('tab', {name:/Headers/}).click()
    await page.getByRole('button', {name:'+ Add header', exact:true}).click()
    await page.getByRole('tab', {name:/Params/}).waitFor()
    await page.getByPlaceholder('https://example.com/health', {exact:true}).focus()
    await page.keyboard.press('Control+Enter')
    await page.getByText(/Status\s*200/).waitFor()
    await page.getByText(/\d+ passed \/ \d+ failed/).waitFor()
    assert.equal(hits, 1)

    await page.getByRole('button', {name:'Save Monitor', exact:true}).click()
    await page.waitForURL(/\/monitors$/)
    const saved = await data(await request(`/api/v1/monitors/${monitorId}`, 'GET', identity, scope))
    assert.match(saved.data.body, /X-Demo: abc/, 'PUT persisted the serialized .bru')

    await page.goto(`${base}/monitors/${monitorId}/edit`)
    await page.getByRole('tab', {name:/Params/}).waitFor()
    await page.getByRole('button', {name:'Raw (.bru)', exact:true}).click()
    assert.match(await page.locator('textarea.font-mono').first().inputValue(), /X-Demo: abc/, 'saved .bru survives reload')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    fixture.closeAllConnections()
    await new Promise<void>(r => fixture.close(() => r()))
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser opens an empty Bruno request directly in the UI editor', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined, monitorId: number | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('bruno-empty-ui')
    scope = await workspace(identity, 'Bruno empty UI')
    const created = await data(await request('/api/v1/monitors', 'POST', identity, scope, {type:'bruno', name:'Empty Bruno', active:false}))
    monitorId = created.data.id
    const context = await browser.newContext({viewport:{width:1280,height:900}})
    const cookies = identity.cookie.split('; ').map(part => { const index = part.indexOf('='); return {name:part.slice(0,index),value:part.slice(index+1),url:base} })
    await context.addCookies([...cookies,
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitorId}/edit`)
    await page.getByRole('tab', {name:/Params/}).waitFor()
    assert.equal(await page.getByText('HTTP_BLOCK_REQUIRED').count(), 0, 'empty request must not show a parse error')
    assert.equal(await page.locator('textarea.font-mono').count(), 0, 'UI editor is the default view')
    await page.getByPlaceholder('https://example.com/health', {exact:true}).fill('http://127.0.0.1:1/health')
    await page.getByRole('button', {name:'Raw (.bru)', exact:true}).click()
    assert.match(await page.locator('textarea.font-mono').first().inputValue(), /http:\/\/127.0.0.1:1\/health/)
    await page.getByText('Unsaved changes').waitFor()
    await page.getByRole('button', {name:'Reset', exact:true}).click()
    await page.getByRole('tab', {name:/Params/}).waitFor()
    assert.equal(await page.getByPlaceholder('https://example.com/health', {exact:true}).inputValue(), '')
    assert.equal(await page.getByText('Unsaved changes').count(), 0)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser shows preserved script and tests blocks as read-only tabs', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined, monitorId: number | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('bruno-script-tabs')
    scope = await workspace(identity, 'Bruno script tabs')
    const source = `meta {
  name: Script tabs
  type: http
}

get {
  url: http://127.0.0.1:1/health
  body: none
  auth: none
}

script:pre-request {
  req.setHeader('X-Ignored', '1');
}

tests {
  test('ignored', () => {});
}

settings {
  encodeUrl: false
}
`
    const created = await data(await request('/api/v1/monitors', 'POST', identity, scope, {type:'bruno', name:'Script tabs', active:false, body:source}))
    monitorId = created.data.id
    const context = await browser.newContext({viewport:{width:1280,height:900}})
    const cookies = identity.cookie.split('; ').map(part => { const index = part.indexOf('='); return {name:part.slice(0,index),value:part.slice(index+1),url:base} })
    await context.addCookies([...cookies,
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitorId}/edit`)
    await page.getByRole('tab', {name:/Params/}).waitFor()
    await page.getByRole('tab', {name:/Script/}).click()
    assert.match(await page.getByLabel('Pre-request script').inputValue(), /X-Ignored/)
    await page.getByRole('tab', {name:/Tests/}).click()
    assert.match(await page.getByLabel('Tests').inputValue(), /test\('ignored'/)
    await page.getByRole('tab', {name:/Settings/}).click()
    assert.match(await page.getByLabel('Request settings').inputValue(), /encodeUrl: false/)
    await page.getByRole('tab', {name:/Script/}).click()
    await page.getByLabel('Pre-request script').fill("req.setHeader('X-Demo', '1');")
    await page.getByRole('button', {name:'Raw (.bru)', exact:true}).click()
    assert.match(await page.locator('textarea.font-mono').first().inputValue(), /X-Demo/)
    await page.getByRole('button', {name:'UI editor', exact:true}).click()
    await page.getByRole('tab', {name:/Script/}).click()
    await page.getByLabel('Pre-request script').fill('')
    await page.getByRole('button', {name:'Raw (.bru)', exact:true}).click()
    assert.doesNotMatch(await page.locator('textarea.font-mono').first().inputValue(), /script:pre-request/)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser shows a readable message for an invalid .bru request', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined, monitorId: number | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('bruno-invalid-ui')
    scope = await workspace(identity, 'Bruno invalid UI')
    const created = await data(await request('/api/v1/monitors', 'POST', identity, scope, {
      type: 'bruno', name: 'Invalid Bruno', active: false, body: 'meta {\n  name: Invalid\n  type: http\n}\n',
    }))
    monitorId = created.data.id
    const context = await browser.newContext({viewport:{width:1280,height:900}})
    const cookies = identity.cookie.split('; ').map(part => { const index = part.indexOf('='); return {name:part.slice(0,index),value:part.slice(index+1),url:base} })
    await context.addCookies([...cookies,
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage()
    await page.goto(`${base}/monitors/${monitorId}/edit`)
    await page.getByText(/single GET\/POST/).waitFor()
    assert.equal(await page.getByRole('tab', {name:/Params/}).count(), 0)
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser renders the editor at mobile width with scrollable tables', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined, monitorId: number | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('bruno-mobile-ui')
    scope = await workspace(identity, 'Bruno mobile UI')
    const source = `meta {\n  name: Mobile\n  type: http\n}\nget {\n  url: http://127.0.0.1:1/health\n  body: none\n  auth: none\n}\nparams:query {\n  token: abc\n}\n`
    const created = await data(await request('/api/v1/monitors', 'POST', identity, scope, {type:'bruno', name:'Mobile', active:false, body:source}))
    monitorId = created.data.id
    const context = await browser.newContext({viewport:{width:390,height:844}})
    const cookies = identity.cookie.split('; ').map(part => { const index = part.indexOf('='); return {name:part.slice(0,index),value:part.slice(index+1),url:base} })
    await context.addCookies([...cookies,
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage()
    await page.goto(`${base}/monitors/${monitorId}/edit`)
    await page.getByRole('tab', {name:/Params/}).waitFor()
    assert.equal(await page.locator('.bruno-editor .overflow-x-auto').count() > 0, true)
    assert.equal(await page.getByPlaceholder('Name').first().isVisible(), true)
    await page.screenshot({path:'/tmp/opencode/bruno-mobile.png', fullPage:true})
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser sends a request built from scratch in the UI editor', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined, monitorId: number | undefined, hits = 0
  const fixture = http.createServer((_req, res) => {
    hits++
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ok: true}))
  })
  await new Promise<void>(r => fixture.listen(0, '127.0.0.1', r))
  const origin = `http://127.0.0.1:${(fixture.address() as any).port}`
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('bruno-ui-send')
    scope = await workspace(identity, 'Bruno UI Send')
    const many: Record<string, string> = {}
    for (let i = 0; i < 55; i++) many[`VAR_${String(i).padStart(3, '0')}`] = String(i)
    await data(await request(`/api/v1/workspaces/${scope.workspaceId}/environments/${scope.environmentId}`, 'PUT', identity, scope, {variables: many}))
    const created = await data(await request('/api/v1/monitors', 'POST', identity, scope, {type:'bruno', name:'UI Send', active:false}))
    monitorId = created.data.id
    const context = await browser.newContext({viewport:{width:1280,height:900}})
    const cookies = identity.cookie.split('; ').map(part => { const index = part.indexOf('='); return {name:part.slice(0,index),value:part.slice(index+1),url:base} })
    await context.addCookies([...cookies,
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitorId}/edit`)
    await page.getByRole('tab', {name:/Params/}).waitFor()
    await page.getByRole('tab', {name:/Vars/}).click()
    await page.getByText(/Showing 50 of 55 variables/).waitFor()
    await page.getByRole('tab', {name:/Params/}).click()

    const send = page.getByRole('button', {name:'Send request', exact:true})
    assert.equal(await send.isDisabled(), true, 'Send must stay disabled until a URL is entered')
    await page.getByText('Enter a URL to enable Send.').waitFor()
    const urlField = page.getByPlaceholder('https://example.com/health', {exact:true})
    await urlField.fill('ftp://example.com/health')
    await page.getByText(/URL should start with/).waitFor()
    assert.equal(await send.isDisabled(), true, 'an invalid URL scheme blocks Send')
    await urlField.fill(`${origin}/health`)
    assert.equal(await page.getByText(/URL should start with/).count(), 0, 'a valid URL clears the hint')
    assert.equal(await send.isEnabled(), true, 'UI edits must enable Send without switching to Raw')
    await send.click()
    await page.getByText(/Status\s*200/).waitFor()
    assert.equal(hits, 1, 'the request built in the UI editor reached the fixture')

    await page.getByRole('button', {name:'Raw (.bru)', exact:true}).click()
    assert.match(await page.locator('textarea.font-mono').first().inputValue(), new RegExp(origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'Send serialized the UI model to .bru')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    fixture.closeAllConnections()
    await new Promise<void>(r => fixture.close(() => r()))
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser edits environment variables directly from a monitor form', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined, monitorId: number | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('bruno-env-from-monitor')
    scope = await workspace(identity, 'Bruno env from monitor')
    const created = await data(await request('/api/v1/monitors', 'POST', identity, scope, {
      type: 'http', name: 'Env from monitor', url: '{{TOPLEVEL_VAR}}/health', active: false,
    }))
    monitorId = created.data.id
    const context = await browser.newContext({viewport:{width:1280,height:900}, permissions:['clipboard-read','clipboard-write']})
    const cookies = identity.cookie.split('; ').map(part => { const index = part.indexOf('='); return {name:part.slice(0,index),value:part.slice(index+1),url:base} })
    await context.addCookies([...cookies,
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitorId}/edit`)

    await page.getByRole('button', {name:'Edit environment variables', exact:true}).click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    await dialog.getByPlaceholder('VARIABLE_NAME').first().fill('TOPLEVEL_VAR')
    await dialog.getByPlaceholder('value', {exact:true}).first().fill('demo')
    await dialog.getByLabel(/Preview placeholders/).fill('{{TOPLEVEL_VAR}}/health')
    await dialog.getByText(/demo\/health/).waitFor()
    await dialog.getByLabel('Copy token for variable 1').click()
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '{{TOPLEVEL_VAR}}')
    await dialog.getByRole('button', {name:/Save/i}).first().click()
    await dialog.getByText(/reschedul/i).waitFor()
    await dialog.getByRole('button', {name:'Close', exact:true}).first().click()
    await dialog.waitFor({state:'hidden'})

    await page.reload()
    await page.getByRole('button', {name:'Edit environment variables', exact:true}).click()
    const reopened = page.getByRole('dialog')
    await reopened.waitFor()
    assert.equal(await reopened.getByPlaceholder('VARIABLE_NAME').first().inputValue(), 'TOPLEVEL_VAR', 'the new variable survives reload')
    assert.equal(await reopened.getByPlaceholder('value', {exact:true}).first().inputValue(), 'demo')
    await reopened.getByRole('button', {name:'Reset changes'}).click()
    assert.equal(await reopened.getByPlaceholder('VARIABLE_NAME').first().inputValue(), 'TOPLEVEL_VAR', 'reset restores the saved variable')
    await reopened.getByRole('button', {name:'Close', exact:true}).first().click()
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser deep links a monitor environment into Settings', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('bruno-env-deeplink')
    scope = await workspace(identity, 'Bruno env deep link')
    const second = await data(await request(`/api/v1/workspaces/${scope.workspaceId}/environments`, 'POST', identity, scope, {name:'staging'}))
    const context = await browser.newContext({viewport:{width:1280,height:900}, permissions:['clipboard-read','clipboard-write']})
    const cookies = identity.cookie.split('; ').map(part => { const index = part.indexOf('='); return {name:part.slice(0,index),value:part.slice(index+1),url:base} })
    await context.addCookies([...cookies,
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage()
    await page.goto(`${base}/settings/workspaces?environment=${second.data.id}`)
    const select = page.getByLabel('Edit environment')
    await select.waitFor()
    await page.waitForFunction(expected => (document.querySelector('select[aria-label="Edit environment"]') as HTMLSelectElement | null)?.value === expected, String(second.data.id))
    assert.equal(await select.inputValue(), String(second.data.id), 'the query parameter selects the requested environment')

    await page.getByLabel('Variable name 1').fill('PREVIEW_VAR')
    await page.getByLabel('Variable value 1').fill('hello')
    await page.getByLabel('Preview placeholders').fill('{{PREVIEW_VAR}}/health')
    await page.getByText(/hello\/health/).waitFor()
    await page.getByLabel('Copy token for variable 1').click()
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '{{PREVIEW_VAR}}')
    await page.getByRole('button', {name:'Reset changes'}).click()
    assert.equal(await page.getByLabel('Variable name 1').inputValue(), '', 'reset restores the saved variables')
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
