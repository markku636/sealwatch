import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,type Identity,type Scope} from './helpers/http'
import {checkBrowserFlow, defaultDeps} from '../server/services/monitor/checkers/browser-flow-checker'

const launch = () => chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
// 改版後的頁面：#buy 不見了（改名成 #purchase），文字還在
const HTML = `<!doctype html><title>Shop</title><button id="purchase" data-testid="buy" onclick="document.querySelector('p').textContent='Thanks'">Buy now</button><p>Cart</p>`

// D13：主要 selector 找不到時改用備援、檢查仍通過但標記；文字不符這種真的失敗不會被備援掩蓋
test('browser flow heals a missing selector with a fallback, but not a real failure', {timeout:60000}, async () => {
  const server = createServer((req, res) => res.writeHead(200, {'content-type':'text/html'}).end(HTML))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as any).port}/`
  const run = (steps: unknown[]) => checkBrowserFlow({id: 0, url, body: JSON.stringify({startUrl: url, steps, waitTimeoutMs: 1500})}, Date.now(), undefined,
    {...defaultDeps, launch, resolve: async () => {}, saveFailure: async () => {}, saveTrace: async () => {}}) as Promise<any>
  try {
    const healed = await run([
      {action: 'goto'},
      {action: 'click', selector: '#buy', fallbackSelectors: ['#gone', '[data-testid="buy"]', 'internal:text="Buy now"s']},
      {action: 'assertText', selector: 'p', value: 'Thanks'},
    ])
    assert.equal(healed.status, 1, healed.msg); assert.equal(healed.code, 'FLOW_FALLBACK_USED')
    assert.deepEqual(healed.flowSteps[1], {...healed.flowSteps[1], status: 'pass', fallback: 2, detail: 'FALLBACK_USED'})
    assert.match(healed.msg, /step 2 \(#2\)/)

    const plain = await run([{action: 'goto'}, {action: 'click', selector: '#purchase', fallbackSelectors: ['#gone']}])
    assert.equal(plain.code, 'FLOW_OK'); assert.equal(plain.flowSteps[1].fallback, undefined)

    // 文字不符：元素找得到，不換 selector
    const mismatch = await run([{action: 'goto'}, {action: 'assertText', selector: 'p', value: 'Thanks', fallbackSelectors: ['button']}])
    assert.equal(mismatch.status, 0); assert.equal(mismatch.flowSteps[1].detail, 'TEXT_MISMATCH')
    // 沒有可用的備援：維持原本的失敗
    const failed = await run([{action: 'goto'}, {action: 'click', selector: '#buy', fallbackSelectors: ['#gone']}])
    assert.equal(failed.status, 0); assert.equal(failed.code, 'FLOW_STEP_FAILED')
  } finally { server.close() }
})

test('flows page edits fallback selectors per step', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await launch()
  try {
    identity = await user('fallback-owner'); scope = await workspace(identity, 'Fallback')
    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/browser-flows`)
    await page.waitForFunction(() => !!(document.querySelector('#__nuxt') as any)?.__vue_app__)
    // 預設第 2 步是 assertVisible h1：可以加備援；第 1 步 goto 沒有
    const fallbacks = page.getByTestId('step-fallbacks')
    await fallbacks.first().waitFor()
    assert.equal(await fallbacks.count(), 1)
    await fallbacks.first().locator('summary').click()
    const box = page.getByLabel('Step 2 fallback selectors')
    await box.fill('h1')
    await page.getByText(/must differ from each other and from the selector/).waitFor()
    await box.fill('[data-testid="title"]\nheader h1')
    assert.match(await fallbacks.first().locator('summary').innerText(), /\(2\)/)
    assert.equal(await page.getByText(/must differ/).count(), 0)
    // 匯入 JSON 帶回備援
    await page.getByLabel('Flow JSON').fill(JSON.stringify({name: 'x', url: 'https://example.com', body: {steps: [{action: 'goto'}, {action: 'click', selector: '#a', fallbackSelectors: ['#b', '#c']}]}}))
    await page.getByRole('button', {name: 'Import as draft'}).click()
    assert.equal(await page.getByLabel('Step 2 fallback selectors').inputValue(), '#b\n#c')
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup([identity].filter(Boolean) as Identity[], [scope].filter(Boolean) as Scope[])
  }
})
