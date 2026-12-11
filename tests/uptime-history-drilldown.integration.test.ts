import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser drills from a heatmap day into its heartbeats', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heatmap-drilldown')
    scope = await workspace(identity, 'Heatmap drilldown')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Drill target',type:'http',url:'http://127.0.0.1:1/',active:true}))
    const today = new Date().toISOString().slice(0, 10)
    const yesterday = new Date(Date.now() - 86400_000).toISOString().slice(0, 10)
    await prisma.heartbeat.createMany({data:[
      {monitorId:monitor.data.id, status:0, time:new Date(`${today}T09:00:00.000Z`), coverageSeconds:3600, ping:5, checkCode:'CONNECTION_REFUSED'},
      {monitorId:monitor.data.id, status:1, time:new Date(`${yesterday}T09:00:00.000Z`), coverageSeconds:3600, ping:5},
    ]})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.locator('.uptime-history [title^="20"]').first().waitFor()

    await page.locator(`.uptime-history button[title^="${today}"]`).click()
    const panel = page.locator('.card').filter({hasText:`${today} (UTC)`})
    await panel.getByText('Check failed').first().waitFor()
    assert.match(await panel.getByLabel('Day heartbeat summary').innerText(), /\d+/)
    await page.getByLabel('Filter day heartbeats').selectOption('down')
    const dayRows = page.getByLabel('Day heartbeats').locator('tbody tr')
    const fixtureRow = dayRows.filter({hasText:'CONNECTION_REFUSED'})
    for (let i = 0; i < 50 && await fixtureRow.count() !== 1; i++) await page.waitForTimeout(100)
    assert.equal(await fixtureRow.count(), 1, 'down filter keeps the seeded failure')
    for (const text of await dayRows.allInnerTexts()) assert.match(text, /DOWN/, 'only down events survive the filter')
    await page.getByLabel('Search day heartbeats').fill('no-such-code')
    const dayEmpty = panel.getByText(/No events match these filters|沒有符合條件的事件/)
    await dayEmpty.waitFor()
    await dayEmpty.getByRole('button', {name:/Reset filters|重設篩選/}).click()
    assert.equal(await page.getByLabel('Filter day heartbeats').inputValue(), 'all')
    assert.equal(await page.getByLabel('Search day heartbeats').inputValue(), '')
    assert.match(await panel.innerText(), /CONNECTION_REFUSED/)
    assert.match(await panel.innerText(), /09:00:00/)
    assert.match(await panel.innerText(), new RegExp(today), 'the UTC date is unchanged')

    const table = page.getByLabel('Day heartbeats')
    const headers = (await table.locator('thead th').allInnerTexts()).map(text => text.trim())
    assert.equal(headers.length, 5, 'status, message and code have separate columns')
    assert.match(headers[0]!, /UTC/)
    assert.match(headers[1]!, /Status|狀態/)
    assert.match(headers[2]!, /Ping/)
    assert.match(headers[3]!, /Message|訊息/)
    assert.match(headers[4]!, /Check code|檢查代碼/)
    const cells = fixtureRow.locator('td')
    assert.equal(await cells.count(), 5)
    assert.match(await cells.nth(0).innerText(), /09:00:00/)
    assert.match(await cells.nth(1).innerText(), /DOWN/)
    assert.match(await cells.nth(2).innerText(), /5/)
    assert.match(await cells.nth(3).innerText(), /Check failed/)
    assert.match(await cells.nth(4).innerText(), /CONNECTION_REFUSED/)
    assert.equal(await page.locator(`.uptime-history button[title^="${today}"].ring-2`).count(), 1, 'selected day is highlighted')
    await panel.getByRole('button', {name:/Close day details|關閉日詳情/}).click()
    assert.equal(await page.locator(`.card:has-text("${today} (UTC)")`).count(), 0, 'panel closes')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser ignores a late day response after switching days', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heatmap-race')
    scope = await workspace(identity, 'Heatmap race')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Race day target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const today = new Date().toISOString().slice(0, 10)
    const yesterday = new Date(Date.now() - 86400_000).toISOString().slice(0, 10)
    await prisma.heartbeat.createMany({data:[
      {monitorId:monitor.data.id, status:0, time:new Date(`${today}T09:00:00.000Z`), coverageSeconds:60, ping:5, checkCode:'CODE_A'},
      {monitorId:monitor.data.id, status:0, time:new Date(`${yesterday}T09:00:00.000Z`), coverageSeconds:60, ping:5, checkCode:'CODE_B'},
    ]})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/api/v1/monitors/*/heartbeats*', async route => {
      try {
        const from = new URL(route.request().url()).searchParams.get('from') || ''
        if (from.startsWith(today)) await new Promise(resolve => setTimeout(resolve, 1200))
        await route.continue()
      } catch { /* cancelled by a newer day or by closing the panel */ }
    })
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.locator('.uptime-history [title^="20"]').first().waitFor()

    await page.locator(`.uptime-history button[title^="${today}"]`).click()
    await page.locator(`.uptime-history button[title^="${yesterday}"]`).click()
    const panel = page.locator('.card').filter({hasText:`${yesterday} (UTC)`})
    await panel.getByText('CODE_B').first().waitFor()
    await page.waitForTimeout(1500)
    assert.doesNotMatch(await panel.innerText(), /CODE_A/, 'the delayed first day never overwrites the second')

    await panel.getByRole('button', {name:/Close day details|關閉日詳情/}).click()
    await page.waitForTimeout(1500)
    assert.equal(await page.locator('.card').filter({hasText:`${today} (UTC)`}).count(), 0, 'a cancelled response does not refill a closed panel')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser closes a drilled day with Escape and restores focus', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heatmap-escape')
    scope = await workspace(identity, 'Heatmap escape')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Escape day target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const day = new Date(Date.now() - 86400_000).toISOString().slice(0, 10)
    await prisma.heartbeat.create({data:{monitorId:monitor.data.id, status:0, time:new Date(`${day}T09:00:00.000Z`), coverageSeconds:60, ping:5, checkCode:'ESC_CODE'}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    const cell = page.locator(`.uptime-history button[title^="${day}"]`)
    await cell.waitFor()
    await cell.click()
    await page.getByText(`${day} (UTC)`).first().waitFor()
    await page.getByLabel('Search day heartbeats').press('Escape')
    await page.waitForFunction(() => !new URLSearchParams(location.search).has('day'))
    assert.equal(await page.getByText(`${day} (UTC)`).count(), 0)
    assert.equal(await page.evaluate(expected => document.activeElement?.getAttribute('title')?.startsWith(expected), day), true, 'focus returns to the original day')
    assert.equal(await cell.getAttribute('aria-pressed'), 'false')
    // 只算日期格（aria-pressed）：同區的範圍下拉（AppSelect 觸發鈕）本來就該在 tab 順序裡
    assert.equal(await page.locator('.uptime-history button[aria-pressed][tabindex="0"]').count(), 1, 'still a single tab stop')

    await cell.click()
    await page.getByText(`${day} (UTC)`).first().waitFor()
    await cell.press('Escape')
    await page.waitForFunction(() => !new URLSearchParams(location.search).has('day'))
    assert.equal(await page.getByText(`${day} (UTC)`).count(), 0, 'Escape works from the heatmap cell too')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser navigates heatmap days with arrow keys', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heatmap-arrows')
    scope = await workspace(identity, 'Heatmap arrows')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Arrow heatmap target',type:'http',url:'http://127.0.0.1:1/',active:false}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.locator('.uptime-history [title^="20"]').first().waitFor()
    assert.equal(await page.locator('.uptime-history button[aria-pressed][tabindex="0"]').count(), 1, 'only one day is in the tab order')

    const start = page.locator('.uptime-history button[aria-pressed][tabindex="0"]')
    const startTitle = await start.getAttribute('title')
    await start.focus()
    await page.keyboard.press('ArrowLeft')
    const left = await page.evaluate(() => document.activeElement?.getAttribute('title'))
    assert.ok(left && left !== startTitle, 'ArrowLeft moves to the previous week')
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('title')), startTitle, 'ArrowRight returns to the same day (clamped moves are symmetric here)')
    await page.keyboard.press('ArrowUp')
    assert.ok((await page.evaluate(() => document.activeElement?.getAttribute('title'))) !== startTitle, 'ArrowUp moves to the previous day')
    await page.keyboard.press('Enter')
    await page.locator('.card').filter({hasText:/\(UTC\)/}).first().waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser restores a shared heatmap day from the URL', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heatmap-share')
    scope = await workspace(identity, 'Heatmap share')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Share day target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const day = new Date(Date.now() - 86400_000).toISOString().slice(0, 10)
    await prisma.heartbeat.create({data:{monitorId:monitor.data.id, status:0, time:new Date(`${day}T09:00:00.000Z`), coverageSeconds:60, ping:5, checkCode:'SHARE_CODE'}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.locator(`.uptime-history button[title^="${day}"]`).click()
    await page.waitForFunction(expected => new URLSearchParams(location.search).get('day') === expected, day)
    await page.reload()
    await page.getByText(`${day} (UTC)`).first().waitFor()
    await page.waitForFunction(expected => !!document.querySelector(`.uptime-history button[title^="${expected}"][aria-pressed="true"]`), day)
    assert.equal(await page.getByRole('button', {name:/Close day details|關閉日詳情/}).count(), 1)
    await page.getByRole('button', {name:/Close day details|關閉日詳情/}).click()
    await page.waitForFunction(() => !new URLSearchParams(location.search).has('day'))

    await page.goto(`${base}/monitors/${monitor.data.id}?day=2026-13-99`)
    await page.getByText('Share day target').first().waitFor()
    await page.waitForTimeout(500)
    assert.equal(await page.getByRole('button', {name:/Close day details|關閉日詳情/}).count(), 0, 'an invalid day does not open a panel')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser exposes heatmap day details to assistive tech', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heatmap-a11y')
    scope = await workspace(identity, 'Heatmap a11y')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'A11y heatmap target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const today = new Date(Date.now() - 86400_000).toISOString().slice(0, 10)
    await prisma.heartbeat.create({data:{monitorId:monitor.data.id, status:0, time:new Date(`${today}T09:00:00.000Z`), coverageSeconds:60, ping:5}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.getByText('A11y heatmap target').first().waitFor()
    const day = page.locator(`.uptime-history button[title^="${today}"]`)
    await day.waitFor()
    const label = await day.getAttribute('aria-label') || ''
    assert.match(label, /uptime/, 'the accessible name exposes the uptime value')
    assert.equal(await day.getAttribute('aria-pressed'), 'false')
    await day.focus()
    await day.press('Enter')
    await page.getByText(`${today} (UTC)`).first().waitFor()
    assert.equal(await day.getAttribute('aria-pressed'), 'true')
    assert.match(await day.getAttribute('aria-label') || '', /Selected|已選取/)
    await page.getByRole('button', {name:/Close day details|關閉日詳情/}).click()
    await page.waitForTimeout(300)
    assert.equal(await day.getAttribute('aria-pressed'), 'false', 'closing the panel clears the pressed state')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser retries a failed day heartbeat load without losing the UTC date', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('heatmap-retry')
    scope = await workspace(identity, 'Heatmap retry')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Retry day target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const today = new Date().toISOString().slice(0, 10)
    await prisma.heartbeat.create({data:{
      monitorId:monitor.data.id, status:0, time:new Date(`${today}T09:00:00.000Z`), coverageSeconds:60, ping:5, checkCode:'RETRY_CODE',
    }})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    let fail = true
    await page.route('**/api/v1/monitors/*/heartbeats*', async route => {
      const from = new URL(route.request().url()).searchParams.get('from') || ''
      if (fail && from.startsWith(today)) await route.fulfill({status:500, contentType:'application/json', body:'{}'})
      else await route.continue()
    })
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.locator('.uptime-history [title^="20"]').first().waitFor()
    await page.locator(`.uptime-history button[title^="${today}"]`).click()
    const panel = page.locator('.card').filter({hasText:`${today} (UTC)`})
    await panel.getByRole('alert').waitFor()
    fail = false
    await panel.getByRole('button', {name:/Retry|重試/}).click()
    await panel.getByText('RETRY_CODE').first().waitFor()
    assert.equal(await panel.getByRole('alert').count(), 0, 'a successful retry clears the error')
    assert.match(await panel.innerText(), new RegExp(today), 'the UTC date is unchanged')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
