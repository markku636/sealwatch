import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium, type Page} from 'playwright'
import {base,user,workspace,cleanup,type Identity,type Scope} from './helpers/http'

const WORKFLOW_NAV = 'nav[aria-label="Monitoring as code workflow"]'
const CURRENT_STEP = `${WORKFLOW_NAV} [aria-current="step"]`

async function waitForInViewport(page: Page, selector: string) {
  for (let i = 0; i < 60; i++) {
    const box = await page.locator(selector).boundingBox()
    if (box && box.y >= -5 && box.y < 900) return
    await page.waitForTimeout(100)
  }
  assert.fail(`${selector} is scrolled into view`)
}

async function assertCurrentStep(page: Page, label: string) {
  await page.locator(CURRENT_STEP).waitFor()
  assert.equal(await page.locator(CURRENT_STEP).count(), 1, 'exactly one workflow step is current')
  assert.ok((await page.locator(CURRENT_STEP).innerText()).includes(label), `${label} is the current step`)
}

test('monitoring as code workflow stepper tracks load, edit, preview and apply', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('as-code-stepper')
    scope = await workspace(identity, 'As code stepper')
    const context = await browser.newContext({viewport:{width:1280,height:900}})
    // tsx/esbuild keepNames injects __name() into serialized evaluate callbacks.
    await context.addInitScript('globalThis.__name = (fn) => fn')
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))

    // Empty workspace: the only current step is Load.
    await page.goto(`${base}/monitoring-as-code`)
    await page.locator(WORKFLOW_NAV).waitFor()
    await page.waitForTimeout(500)
    assert.equal(await page.locator(`${WORKFLOW_NAV} ol > li`).count(), 4, 'workflow has four steps')
    await assertCurrentStep(page, 'Load')

    // Load current & preview with no monitors: the no-change section must be scrollable to.
    await page.getByRole('button', {name:'Load current & preview'}).click()
    await page.locator('#plan-section').waitFor({state:'visible'})
    assert.ok((await page.locator('#plan-section').innerText()).includes('No changes detected'), 'no-change plan is reachable by id')
    for (let i = 0; i < 3; i++) {
      assert.ok((await page.locator(`${WORKFLOW_NAV} ol > li`).nth(i).innerText()).includes('✓'), `step ${i + 1} is done`)
    }
    assert.equal(await page.locator(CURRENT_STEP).count(), 0, 'no current step after a no-change preview')
    await waitForInViewport(page, '#plan-section')

    // Editing the document moves the marker back to Edit and removes the Apply button.
    const document = JSON.stringify({version:'1.0',monitors:[
      {name:'Stepper API health',type:'http',url:'https://example.com/health',interval:60,timeout:48,method:'GET',active:false},
    ]}, null, 2)
    await page.locator('#as-code-document').fill(document)
    await assertCurrentStep(page, 'Edit')
    assert.equal(await page.getByRole('button', {name:/^Apply \d+ change/}).count(), 0, 'no Apply button before preview')

    // Previewing a single create moves the marker to Confirm & apply; Apply stays gated.
    await page.getByRole('button', {name:/Preview diff/}).click()
    await page.locator('#plan-section').getByText('1 to create').waitFor()
    await assertCurrentStep(page, 'Confirm & apply')
    const apply = page.getByRole('button', {name:'Apply 1 change'})
    await apply.waitFor()
    assert.equal(await apply.isDisabled(), true, 'Apply is disabled until confirmation')

    // Confirm and apply: all four steps are done, no step is current.
    await page.locator('label').filter({hasText:'I reviewed the plan above'}).locator('input[type="checkbox"]').check()
    assert.equal(await apply.isEnabled(), true, 'Apply is enabled after confirmation')
    await apply.click()
    await page.getByRole('heading', {name:'Apply complete'}).waitFor()
    for (let i = 0; i < 4; i++) {
      assert.ok((await page.locator(`${WORKFLOW_NAV} ol > li`).nth(i).innerText()).includes('✓'), `step ${i + 1} is done after apply`)
    }
    assert.equal(await page.locator(CURRENT_STEP).count(), 0, 'no current step after apply')

    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
