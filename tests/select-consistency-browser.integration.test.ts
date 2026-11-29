import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,type Identity,type Scope} from './helpers/http'

test('browser uses the shared select shell with readable selected text', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('select-shell-owner')
    scope = await workspace(identity, 'Select shell')
    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))

    await page.goto(`${base}/monitors`)
    const selects = page.locator('select.app-select')
    await selects.first().waitFor()
    assert.ok(await selects.count() >= 2, 'monitor filters use the shared select component')
    for (const label of ['All statuses', 'All types']) {
      const select = page.locator('select.app-select').filter({has: page.locator(`option:text-is("${label}")`)})
      assert.equal(await select.count(), 1, `${label} uses the shared select shell`)
      const colors = await select.evaluate(el => {
        const style = getComputedStyle(el)
        return [style.color, style.backgroundColor]
      })
      const channels = (value: string) => (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number)
      const lum = (rgb: number[]) => rgb.map((v: number) => {
        const c = v / 255
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
      }).reduce((sum: number, v: number, i: number) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0)
      const fg = lum(channels(colors[0]!)), bg = lum(channels(colors[1]!))
      const contrast = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)
      assert.ok(contrast >= 3, `selected text contrast is readable (${contrast.toFixed(2)}:1)`)
    }

    await page.goto(`${base}/settings/appearance`)
    const languageTrigger = page.getByRole('button').filter({hasText:/English|繁體中文/}).first()
    await languageTrigger.waitFor()
    const languageColor = await languageTrigger.evaluate(el => getComputedStyle(el).color)
    assert.notEqual(languageColor, 'rgba(0, 0, 0, 0)', 'language selector text is readable')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
