import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,type Identity,type Scope} from './helpers/http'
import {convertPlaywrightCodegen} from '../shared/playwright-codegen'
import {checkBrowserFlow, defaultDeps} from '../server/services/monitor/checkers/browser-flow-checker'

const launch = () => chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})

const HTML = `<!doctype html><title>Start</title>
<a href="#more">More information...</a>
<input placeholder="Email" id="email">
<label for="pw">Password</label><input id="pw" onkeydown="if(event.key==='Enter')document.title='Dashboard'">
<button>Sign in</button> <button>Sign in later</button>
<select id="country"><option value="US">US</option><option value="TW">TW</option></select>
<label><input type="checkbox"> Remember me</label>
<div>Plan</div><div>Plan B</div>
<ul data-testid="menu" role="menu"><li role="menuitem">a</li><li role="menuitem">b</li><li role="menuitem" onclick="this.textContent='picked'">c</li></ul>
<h1>Welcome back</h1><p>Saved</p><p>Saved draft</p>
<span class="row">1</span><span class="row">2</span><span class="row">3</span>
<div class="spinner" hidden>…</div>`

// 轉出的選擇器要能被 checker 的 page.click／fill／… 真的用：拿真 Chromium 跑一次完整流程
test('codegen steps run in the real browser-flow checker', {timeout:90000}, async () => {
  const server = createServer((req, res) => res.writeHead(200, {'content-type':'text/html'}).end(HTML))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as any).port}/app`
  try {
    const script = `test('flow', async ({ page }) => {
  await page.goto('${url}');
  await page.getByRole('link', { name: 'More information...' }).click();
  await page.getByPlaceholder('Email').fill('qa@example.com');
  await page.getByLabel('Password', { exact: true }).fill('secret');
  await page.getByLabel('Password').press('Enter');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('#country').selectOption('TW');
  await page.getByRole('checkbox', { name: 'Remember me' }).check();
  await page.locator('div').filter({ hasText: /^Plan$/ }).first().click();
  await page.getByTestId('menu').getByRole('menuitem').nth(2).click();
  await expect(page.getByTestId('menu').getByRole('menuitem').nth(2)).toHaveText('picked');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Welcome');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.locator('.spinner')).not.toBeVisible();
  await expect(page.locator('.row')).toHaveCount(3);
  await expect(page.getByLabel('Password')).toHaveValue('secret');
  await expect(page.getByRole('checkbox', { name: 'Remember me' })).toBeChecked();
  await expect(page).toHaveURL('${url}#more');
  await expect(page).toHaveTitle('Dashboard');
});`
    const converted = convertPlaywrightCodegen(script)
    assert.deepEqual(converted.skipped, []); assert.equal(converted.steps.length, 19)
    const monitor = {id: 0, url, body: JSON.stringify({startUrl: url, steps: converted.steps, waitTimeoutMs: 3000})}
    const result: any = await checkBrowserFlow(monitor, Date.now(), undefined, {...defaultDeps, launch, resolve: async () => {}, saveFailure: async () => {}, saveTrace: async () => {}})
    assert.equal(result.status, 1, JSON.stringify(result).slice(0, 2000))
    assert.equal(result.flowSteps.length, 19)
  } finally { server.close() }
})

test('flows page converts a pasted Playwright script into editable steps', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await launch()
  try {
    identity = await user('codegen-owner'); scope = await workspace(identity, 'Codegen')
    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/browser-flows`)
    // 高負載下按鈕可能早於 hydration 被按到：沒生效就重按（最多 5 次）
    for (let attempt = 0; attempt < 5 && !(await page.getByTestId('codegen-script').count()); attempt++) {
      await page.getByTestId('import-mode-codegen').click()
      await page.getByTestId('codegen-script').waitFor({timeout: 3000}).catch(() => {})
    }
    await page.getByTestId('codegen-script').fill(`import { test, expect } from '@playwright/test';
test('test', async ({ page }) => {
  await page.goto('https://shop.example.com/');
  await page.getByRole('link', { name: 'Cart' }).click();
  await expect(page.getByText('Your cart')).toBeVisible();
  const page1Promise = page.waitForEvent('popup');
});`)
    await page.getByTestId('codegen-convert').click()
    const report = page.getByTestId('codegen-report')
    await report.waitFor()
    assert.match(await report.innerText(), /Converted 3 steps/)
    assert.equal(await page.getByTestId('codegen-skipped').count(), 1)
    assert.match(await page.getByTestId('codegen-skipped').innerText(), /Line 6/)
    assert.equal(await page.getByLabel('Flow name', {exact: true}).inputValue(), 'shop.example.com')
    assert.match(await page.locator('body').innerText(), /Converted 3 steps from the Playwright script/)
    const selectors = await page.locator('input[aria-label*="selector" i]').evaluateAll(nodes => nodes.map(node => (node as HTMLInputElement).value))
    assert.ok(selectors.includes('internal:role=link[name="Cart"i]'), JSON.stringify(selectors))
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup([identity].filter(Boolean) as Identity[], [scope].filter(Boolean) as Scope[])
  }
})
