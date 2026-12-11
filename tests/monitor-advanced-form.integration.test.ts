import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

test('advanced monitor form: query whitelist, startUrl serialization, edit restore and Bruno suites link', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('advanced-form')
    scope = await workspace(identity, 'Advanced form')
    const startUrl = 'http://127.0.0.1:32511/flow-start'

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addInitScript('globalThis.__name = (fn) => fn')
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    // Loopback only: the form must not need any external network to hydrate.
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))

    const typeSelect = page.locator('select.app-select').first()
    const nameInput = page.getByPlaceholder('My Monitor')
    const urlInput = page.getByPlaceholder('https://example.com')
    const configInput = page.getByLabel('Checker JSON configuration')

    // 1. A whitelisted ?type preselects browser-flow. Its strict config schema only
    //    accepts startUrl, so the submitted body must carry startUrl and no `url`.
    await page.goto(`${base}/monitors/add?type=browser-flow`)
    await typeSelect.waitFor()
    await page.waitForFunction(() => (document.querySelector('select.app-select') as HTMLSelectElement)?.value === 'browser-flow')
    assert.equal(await typeSelect.inputValue(), 'browser-flow')
    await nameInput.fill('Browser flow from add page')
    await urlInput.fill(startUrl)
    await configInput.fill(JSON.stringify({steps:[{action:'goto'},{action:'assertVisible',selector:'body'}]}))
    await page.locator('button[type="submit"]').click()
    await page.waitForURL(/\/monitors\/\d+$/)
    const createdId = Number(new URL(page.url()).pathname.split('/').pop())
    const created = await data(await request(`/api/v1/monitors/${createdId}`,'GET',identity,scope))
    assert.equal(created.data.type, 'browser-flow')
    const savedBody = JSON.parse(created.data.body)
    assert.equal(savedBody.startUrl, startUrl)
    assert.equal(Object.hasOwn(savedBody,'url'), false, 'browser-flow body must not contain an extra url key')

    // 2. A value outside the whitelist is ignored: the form keeps its http default.
    await page.goto(`${base}/monitors/add?type=not-allowed-type`)
    await nameInput.waitFor()
    await page.waitForFunction(() => !!document.querySelector('select.app-select'))
    assert.equal(await typeSelect.inputValue(), 'http')

    // 3. Editing restores the URL from body.startUrl (the editor DTO hides `url`).
    await page.goto(`${base}/monitors/${createdId}/edit`)
    await urlInput.waitFor()
    await page.waitForFunction(expected => (document.querySelector('input[placeholder="https://example.com"]') as HTMLInputElement)?.value === expected, startUrl)
    assert.equal(await urlInput.inputValue(), startUrl)

    // 4. Bruno copy switches the form to the multi-step Bruno suite type (P3: /bruno-tests is no longer a separate page).
    await page.goto(`${base}/monitors/add?type=bruno`)
    await typeSelect.waitFor()
    await page.waitForFunction(() => (document.querySelector('select.app-select') as HTMLSelectElement)?.value === 'bruno')
    const suitesButton = page.getByRole('button', {name:/Bruno suites/})
    await suitesButton.waitFor()
    await suitesButton.click()
    await page.getByTestId('bruno-suite-settings').waitFor()
    assert.equal(await page.getByLabel('Monitor type').inputValue(), 'bruno-suite')

    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
