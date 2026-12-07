import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

test('browser filters the dashboard with keyboard-accessible stat cards', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('dashboard-a11y')
    scope = await workspace(identity, 'Dashboard a11y')
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Paused a11y target',type:'http',url:'http://127.0.0.1:1/',active:false}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/dashboard`)
    await page.getByText('Paused a11y target').first().waitFor()

    const cards = page.locator('button.stat-card')
    assert.equal(await cards.count(), 6, 'all six stat cards are focusable buttons')
    const paused = cards.filter({hasText:'Paused'})
    assert.equal(await paused.getAttribute('aria-pressed'), 'false')
    // 全量測試負載高時，按鍵可能早於 hydration：最多重按 3 次（每次等 5 秒）
    const filtered = () => page.waitForFunction(() => Array.from(document.querySelectorAll('select')).some(el => (el as HTMLSelectElement).value === 'paused'), null, {timeout:5000}).then(() => true, () => false)
    let applied = false
    for (let attempt = 0; attempt < 3 && !applied; attempt++) {
      if (await paused.getAttribute('aria-pressed') !== 'true') { await paused.focus(); await paused.press('Enter') }
      applied = await filtered()
    }
    assert.ok(applied, 'Enter on the Paused card applies the filter')
    assert.equal(await paused.getAttribute('aria-pressed'), 'true')
    await page.getByText('Paused a11y target').first().waitFor()

    await paused.focus()
    await paused.press('Space')
    assert.equal(await paused.getAttribute('aria-pressed'), 'false', 'pressing again clears the filter')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
