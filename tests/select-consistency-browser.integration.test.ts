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
    // tsx/esbuild keepNames injects __name() into serialized evaluate callbacks.
    await context.addInitScript('globalThis.__name = (fn) => fn')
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

    // The shared shell keeps the selected value while the styling is applied.
    const statusSelect = page.locator('select.app-select').filter({has: page.locator('option:text-is("All statuses")')})
    assert.equal(await statusSelect.inputValue(), 'all', 'shared select keeps its selected value')

    // Single-line selects share one 38px geometry across text/field utility
    // combinations. Probes cover combos not on this page; real filters are measured too.
    const realHeights = await page.locator('select.app-select').evaluateAll(els => els.map(el => Math.round(parseFloat(getComputedStyle(el).height) * 100) / 100))
    assert.ok(realHeights.includes(38), 'monitor filter selects use the shared 38px geometry')
    const geometry = await page.evaluate(() => {
      const combos: Array<[string, string]> = [
        ['plain', 'app-select'],
        ['select-field + text-sm', 'app-select select-field text-sm'],
        ['input-field + text-xs', 'app-select input-field text-xs'],
        ['input-field + text-sm', 'app-select input-field text-sm'],
        ['text-gray-400', 'app-select text-gray-400'],
        ['h-8', 'app-select h-8'],
        ['multiple', 'app-select'],
      ]
      const holder = document.createElement('div')
      holder.style.cssText = 'position:absolute;left:-9999px;top:0;width:240px'
      document.body.append(holder)
      const heights: Record<string, number> = {}
      for (const [name, className] of combos) {
        const select = document.createElement('select')
        select.className = className
        if (name === 'multiple') { select.multiple = true; select.size = 3 }
        select.innerHTML = '<option>one</option><option>two</option><option>three</option>'
        holder.append(select)
        heights[name] = Math.round(parseFloat(getComputedStyle(select).height) * 100) / 100
      }
      holder.remove()
      return heights
    })
    for (const name of ['plain', 'select-field + text-sm', 'input-field + text-xs', 'input-field + text-sm', 'text-gray-400']) {
      assert.equal(geometry[name], 38, `${name} single-line select is 38px tall`)
    }
    const compactSelect = page.locator('select.app-select.h-8').first()
    await compactSelect.waitFor()
    const compactHeight = await compactSelect.evaluate(el => Math.round(parseFloat(getComputedStyle(el).height) * 100) / 100)
    assert.equal(compactHeight, 32, 'WorkspaceSelector compact select stays 32px')
    assert.equal(geometry['h-8'], 32, 'h-8 probe stays 32px')
    assert.notEqual(geometry.multiple, 38, 'multi-select is not forced to the 38px single-line height')

    // w-auto opts out of the width:100% !important shell without removing it.
    const widths = await page.evaluate(() => {
      const holder = document.createElement('div')
      holder.style.cssText = 'position:absolute;left:-9999px;top:0;width:240px'
      document.body.append(holder)
      const make = (className: string) => {
        const select = document.createElement('select')
        select.className = className
        select.innerHTML = '<option>one</option><option>two</option>'
        holder.append(select)
        return select
      }
      const full = make('app-select select-field')
      const auto = make('app-select select-field w-auto text-sm')
      const result = { parent: holder.clientWidth, full: full.getBoundingClientRect().width, auto: auto.getBoundingClientRect().width }
      holder.remove()
      return result
    })
    assert.ok(widths.full >= widths.parent - 1, 'select-field still fills its container')
    assert.ok(widths.auto < widths.parent, 'w-auto select is narrower than its container')
    assert.ok(widths.auto < widths.full, 'w-auto select is narrower than the full-width select')

    // Representative badges keep >=4.5:1 foreground/background contrast.
    const badgeContrast = await page.evaluate(() => {
      const channels = (value: string) => (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number)
      const lum = (rgb: number[]) => rgb.map((value: number) => {
        const c = value / 255
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
      }).reduce((sum: number, value: number, index: number) => sum + value * [0.2126, 0.7152, 0.0722][index]!, 0)
      const measure = (className: string, text: string) => {
        const el = document.createElement('span')
        el.className = className
        el.textContent = text
        document.body.append(el)
        const style = getComputedStyle(el)
        const fg = lum(channels(style.color)), bg = lum(channels(style.backgroundColor))
        const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)
        el.remove()
        return Math.round(ratio * 100) / 100
      }
      const paused = 'badge bg-gray-700 text-gray-400'
      const result: Record<string, number> = {
        paused: measure(paused, 'PAUSED'),
        pending: measure(paused, 'PENDING'),
        na: measure(paused, 'N/A'),
        success: measure('badge badge-success', 'UP'),
        warning: measure('badge badge-warning', 'STALE'),
      }
      const hadDark = document.documentElement.classList.contains('dark')
      document.documentElement.classList.add('dark')
      result.pausedDark = measure(paused, 'PAUSED')
      if (!hadDark) document.documentElement.classList.remove('dark')
      return result
    })
    for (const [name, ratio] of Object.entries(badgeContrast)) {
      assert.ok(ratio >= 4.5, `${name} badge contrast is at least 4.5:1 (${ratio}:1)`)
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
