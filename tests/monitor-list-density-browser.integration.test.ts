import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser switches monitor list density and shows last check', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('density-ui')
    scope = await workspace(identity, 'Density UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Density target',type:'http',url:'http://127.0.0.1:1/health',active:true}))
    const checkedAt = new Date(Date.now()-120000)
    await prisma.monitorState.create({data:{
      monitorId:monitor.data.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId,
      status:0, ping:5, checkCode:'CONNECTION_REFUSED', checkedAt, statusChangedAt:checkedAt,
    }})
    // Extra rows exercise a known icon type and the unknown-type fallback.
    const audit = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Audit target',type:'site-audit',active:false}))
    const legacy = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Legacy target',type:'legacy-custom',active:false}))

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addInitScript('globalThis.__name = (fn) => fn')
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors`)
    await page.getByText('Density target').first().waitFor()

    const card = page.locator('a[href="/monitors/' + monitor.data.id + '"]')
    assert.match(await card.innerText(), /Last check:\s*\d+m ago|Last check:\s*just now/)
    // 監控是啟用的：全套並行時 worker 可能已經真的檢查過、蓋掉種下的狀態（連不到 → NETWORK_ERROR）；這裡只驗檢查碼有顯示
    assert.match(await card.innerText(), /CONNECTION_REFUSED|NETWORK_ERROR/)
    assert.equal(await page.locator('[data-density]').getAttribute('data-density'), 'comfortable')

    await page.getByLabel('Compact monitor list').click()
    assert.equal(await page.locator('[data-density]').getAttribute('data-density'), 'compact')
    assert.equal(await card.getByText('http://127.0.0.1:1/health').count(), 0, 'compact hides the URL line')

    await page.reload()
    await page.waitForFunction(() => document.querySelector('[data-density]')?.getAttribute('data-density') === 'compact')
    assert.equal(await page.locator('[data-density]').getAttribute('data-density'), 'compact', 'density persists after reload')

    // The type filter dropdown shares its option values with the list's type metadata.
    const filterValues = await page.locator('select[aria-label="Monitor type"] option').evaluateAll(options =>
      options.map(option => (option as HTMLOptionElement).value))
    for (const value of ['all','http','keyword','json-query','visual-diff','bruno','browser-flow','website-security-audit','site-compare','push','tcp','group','manual','real-browser']) {
      assert.ok(filterValues.includes(value), `type filter should offer ${value}`)
    }

    // Every row has a type icon in the shared block, in both densities.
    const rows = page.locator('[data-density] > a[href^="/monitors/"]')
    assert.ok(await rows.count() >= 3)
    for (const density of ['compact', 'comfortable']) {
      await page.getByLabel(density === 'compact' ? 'Compact monitor list' : 'Comfortable monitor list').click()
      const rowCount = await rows.count()
      for (let i = 0; i < rowCount; i++) {
        const row = rows.nth(i)
        const icon = row.locator('[title^="Monitor type:"] [aria-hidden="true"]')
        assert.equal(await icon.count(), 1, `${density}: each row has one type icon`)
        assert.ok(await icon.first().isVisible(), `${density}: type icon is visible`)
        assert.match(String(await icon.first().getAttribute('class')), /iconify/, `${density}: type icon is a UIcon`)
        assert.ok(await row.locator('[title^="Monitor type:"] .sr-only').count(), `${density}: screen-reader type label present`)
      }
    }

    // Known type uses its own icon; unknown type degrades to the fallback icon and raw label.
    const auditIcon = page.locator(`a[href="/monitors/${audit.data.id}"] [title^="Monitor type:"]`)
    assert.match(await auditIcon.getAttribute('title') || '', /Website Security audit/)
    const legacyIcon = page.locator(`a[href="/monitors/${legacy.data.id}"] [title^="Monitor type:"]`)
    assert.match(await legacyIcon.getAttribute('title') || '', /legacy-custom/)
    assert.match(String(await legacyIcon.locator('.sr-only').textContent()), /legacy-custom/)

    // 390px: icon and screen-reader label stay visible without horizontal overflow.
    await page.getByLabel('Compact monitor list').click()
    await page.setViewportSize({width:390,height:844})
    const mobileRow = page.locator(`a[href="/monitors/${monitor.data.id}"]`)
    const mobileIcon = mobileRow.locator('[title^="Monitor type:"] [aria-hidden="true"]')
    assert.ok(await mobileIcon.isVisible(), 'type icon stays visible at 390px')
    assert.ok(await mobileRow.locator('[title^="Monitor type:"] .sr-only').count(), 'screen-reader label stays in DOM at 390px')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    assert.ok(overflow <= 1, `no horizontal overflow at 390px (got ${overflow}px)`)

    // Light/dark: the icon inherits a non-transparent, theme-aware text color.
    const colors: string[] = []
    for (const dark of [false, true]) {
      await page.evaluate(isDark => document.documentElement.classList.toggle('dark', isDark), dark)
      const color = await mobileIcon.evaluate(el => getComputedStyle(el).color)
      assert.ok(color && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)', `${dark ? 'dark' : 'light'}: icon color must be readable (got ${color})`)
      colors.push(color)
    }
    assert.notEqual(colors[0], colors[1], 'icon color is theme-aware')

    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
