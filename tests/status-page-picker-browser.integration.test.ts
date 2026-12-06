import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

// P9-U1／U2／U4／U5／U7：狀態頁編輯器的監控選擇器與公開頁分頁網址（2026-12-06 使用者截圖的問題）
test('status page monitor picker: aligned opaque popup, >100 monitors, bulk add, page in URL', {timeout:180000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('status-picker-ui')
    scope = await workspace(identity, 'Status picker UI')
    const ids: number[] = []
    for (let i = 1; i <= 105; i++) {
      const created = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:`Picker M-${String(i).padStart(3,'0')}`,type:'http',url:`http://127.0.0.1:${i}/`,active:false,interval:60}))
      ids.push(created.data.id)
    }
    const slug = 'picker-' + Date.now()
    await data(await request('/api/v1/status-pages', 'POST', identity, scope, {slug, title:'Picker page', perPage:5, monitors: ids.slice(0, 12)}))

    const context = await browser.newContext({viewport:{width:1440,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))

    // 公開頁：12 個監控、每頁 5 個 → 第 2 頁寫進網址，重新整理後仍在第 2 頁
    await page.goto(`${base}/status/${slug}`)
    await page.getByTestId('status-pagination-range').waitFor()
    assert.match(await page.getByTestId('status-pagination-range').innerText(), /1–5 \/ 12/)
    await page.locator('.pagination-btn-number', {hasText:/^2$/}).click()
    await page.waitForFunction(() => location.search.includes('page=2'))
    await page.reload()
    await page.getByTestId('status-pagination-range').waitFor()
    await page.waitForFunction(() => /6–10 \/ 12/.test(document.querySelector('[data-testid=status-pagination-range]')?.textContent || ''))

    // 編輯模式：選擇器
    await page.getByRole('button', {name:/Edit Mode/}).click()
    const trigger = page.getByTestId('status-monitor-picker')
    await trigger.waitFor()
    await trigger.click()
    const popup = page.locator('[role=listbox]').first()
    await popup.waitFor()
    const geometry = await page.evaluate(() => {
      const trig = document.querySelector('[data-testid=status-monitor-picker]')!.getBoundingClientRect()
      const box = document.querySelector('[role=listbox]')!
      let content: Element | null = box
      while (content && !(content as HTMLElement).style?.getPropertyValue('--reka-combobox-trigger-width') && content.parentElement) content = content.parentElement
      const panel = (box.closest('[data-reka-combobox-content],[role=dialog],[data-side]') || box.parentElement!) as HTMLElement
      const rect = panel.getBoundingClientRect(), style = getComputedStyle(panel)
      const item = box.querySelector('[role=option]')!.getBoundingClientRect()
      const hit = document.elementFromPoint(item.left + item.width / 2, item.top + item.height / 2)
      return {triggerWidth: trig.width, popupWidth: rect.width, popupLeft: rect.left, triggerLeft: trig.left, background: style.backgroundColor, hitInside: !!hit && panel.contains(hit)}
    })
    await page.screenshot({path:'.data/validation-logs/status-picker-open.png'})
    assert.ok(Math.abs(geometry.popupWidth - geometry.triggerWidth) <= 2, `popup width ${geometry.popupWidth} should match trigger ${geometry.triggerWidth}`)
    assert.ok(Math.abs(geometry.popupLeft - geometry.triggerLeft) <= 2, 'popup aligned with trigger')
    assert.doesNotMatch(geometry.background, /rgba\(0, 0, 0, 0\)|transparent/, 'popup background is opaque')
    assert.ok(geometry.hitInside, 'nothing (e.g. the footer) is painted over the popup items')

    // 全站一致：頁面上每個 AppSelect 觸發框外觀相同（沒有 Nuxt UI 退回 currentColor 的黑框）
    await page.keyboard.press('Escape')
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.waitForTimeout(400)
    const triggers = await page.evaluate(() => [...document.querySelectorAll('.app-select-trigger')].filter(el => !el.matches(':focus-visible,[data-state=open]')).map(el => {
      const style = getComputedStyle(el)
      return {border: style.borderTopColor, radius: style.borderTopLeftRadius, shadow: style.boxShadow}
    }))
    assert.ok(triggers.length >= 2, 'sidebar selects and the picker all use AppSelect')
    assert.equal(new Set(triggers.map(t => t.border + t.radius)).size, 1, `triggers look different: ${JSON.stringify(triggers)}`)
    assert.ok(triggers.every(t => t.shadow === 'none'), `no stray ring shadow: ${JSON.stringify(triggers)}`)
    await trigger.click()
    await popup.waitFor()

    // P9-U5：超過 50 個選項時虛擬捲動（這裡 93 個），只渲染可見的選項
    const rendered = await page.locator('[role=listbox] [role=option]').count()
    assert.ok(rendered > 0 && rendered < 60, `virtualized list renders only visible options, got ${rendered}`)

    // 第 101 個以後的監控也選得到（舊版只取第一頁 100 筆）
    await page.keyboard.type('M-104')
    await page.getByRole('option', {name:/Picker M-104/}).waitFor()
    await page.getByRole('option', {name:/Picker M-104/}).click()
    await page.keyboard.press('Escape')
    await page.getByRole('button', {name:/^\s*Add 1\s*$/}).click()

    // 全部加入
    const addAll = page.getByTestId('status-add-all-monitors')
    assert.match(await addAll.innerText(), /Add all \(92\)/)
    await addAll.click()
    await addAll.waitFor({state:'detached'})
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
