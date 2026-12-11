import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium, type Page} from 'playwright'
import {base,user,workspace,cleanup,type Identity,type Scope} from './helpers/http'
import {seedDetailMonitors, loginContext} from './helpers/monitor-detail-fixtures'

// 2026-12-12 監控內頁改版：頁首（主要操作＋「更多」）、摘要卡、區塊順序、沒有報告時的空狀態、手機寬度不橫向捲動。
// 截圖輸出到 .data/validation-logs/monitor-detail-{http,wsa,wsa-empty}-{desktop,mobile}.png 供人工比對。

async function noHorizontalScroll(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
}
async function sectionOrder(page: Page): Promise<string[]> {
  return page.locator('[data-testid^="detail-section-"]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-testid')!.replace('detail-section-', '')))
}

test('monitor detail: header, summary cards, section order, empty report state and phone width', {timeout:180000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  const errors: string[] = []
  try {
    identity = await user('detail-layout'); scope = await workspace(identity, 'Detail layout')
    const ids = await seedDetailMonitors(identity, scope)

    // (a) http 監控
    {
      const context = await loginContext(browser, identity, scope, 1280)
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(`${base}/monitors/${ids.http}`, {waitUntil:'networkidle'})
      const header = page.getByTestId('monitor-detail-header')
      await header.waitFor()
      assert.match(await page.getByTestId('monitor-status-badge').innerText(), /UP/)
      assert.match(await page.getByTestId('monitor-interval').innerText(), /Every 1 h/)
      const actions = page.getByTestId('monitor-actions')
      // 主要操作 5 顆（立即檢查、編輯、暫停、調查、更多），其餘收進選單
      assert.equal(await actions.locator(':scope > button, :scope > a, :scope > div > button').count(), 5)
      for (const name of ['Check now', 'Edit', 'Pause', 'Investigate']) assert.equal(await actions.getByRole(name === 'Edit' ? 'link' : 'button', {name, exact:true}).count(), 1, name)
      assert.equal(await page.getByRole('menuitem').count(), 0, 'the menu starts closed')
      await page.getByTestId('monitor-more-actions').click()
      const menu = page.getByTestId('monitor-more-menu')
      await menu.waitFor()
      assert.deepEqual((await menu.getByRole('menuitem').allInnerTexts()).map(text => text.trim()), ['Clone', 'Export .bru', 'Export CSV', 'Badge', 'Delete'])
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('role')), 'menuitem', 'focus moves into the menu')
      await page.keyboard.press('Escape')
      await menu.waitFor({state:'detached'})
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'monitor-more-actions', 'Escape returns focus to the button')
      // 名稱與操作同一列，名稱不被擠成直排
      const title = await page.getByTestId('monitor-title').boundingBox(), actionsBox = await actions.boundingBox()
      assert.ok(title && actionsBox && title.width > title.height * 3 && Math.abs(title.y - actionsBox.y) < 40, `title ${JSON.stringify(title)} actions ${JSON.stringify(actionsBox)}`)

      // 摘要卡：狀態＋回應時間＋平均＋24h／30d 可用率，同一排
      const summary = page.getByTestId('detail-summary')
      assert.match(await summary.getByTestId('detail-summary-status').innerText(), /Current status\s*UP\s*Last check/)
      const cards = summary.locator('[data-testid="detail-summary-card"]')
      assert.equal(await cards.count(), 4)
      assert.match(await cards.nth(0).innerText(), /Response Time\s*\d+ ms\s*Latest check/)
      assert.match(await cards.nth(2).innerText(), /Uptime\s*95\.83%\s*24-hour/)
      const tops = await summary.locator(':scope > div').evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().top)))
      assert.equal(new Set(tops).size, 1, 'summary cards sit on one row on desktop')
      assert.deepEqual(await sectionOrder(page), ['trend', 'availability', 'events', 'settings'])
      assert.match(await page.getByTestId('monitor-settings-summary').innerText(), /Check interval\s*1 h/)
      await page.screenshot({path:'.data/validation-logs/monitor-detail-http-desktop.png', fullPage:true})
      await page.evaluate(() => { document.documentElement.classList.add('dark'); document.documentElement.classList.remove('light') })
      await page.waitForTimeout(400)
      await page.screenshot({path:'.data/validation-logs/monitor-detail-http-desktop-dark.png', fullPage:true})

      await page.setViewportSize({width:390, height:900})
      await page.evaluate(() => { document.documentElement.classList.remove('dark'); document.documentElement.classList.add('light') })
      await page.waitForTimeout(400)
      assert.ok(await noHorizontalScroll(page), 'no horizontal scroll at 390px (http)')
      await page.screenshot({path:'.data/validation-logs/monitor-detail-http-mobile.png', fullPage:true})
      const mobileActions = await actions.boundingBox()
      assert.ok(mobileActions && mobileActions.height < 50, `actions fit on one row at 390px (${mobileActions?.height})`)
      await context.close()
    }

    // (b) 有健檢＋安全報告的網站安全健檢
    {
      const context = await loginContext(browser, identity, scope, 1280)
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(`${base}/monitors/${ids.wsa}`, {waitUntil:'networkidle'})
      await page.getByTestId('security-finding').first().waitFor()
      const audit = page.getByTestId('wsa-summary-audit'), security = page.getByTestId('wsa-summary-security')
      assert.match(await audit.innerText(), /Website audit\s*B\s*84\/100\s*Minimum 70 · View report/)
      assert.match(await security.innerText(), /Security scan\s*C\s*64\/100\s*Minimum 60 · High · View report/)
      assert.doesNotMatch(await page.getByTestId('wsa-summary').innerText(), /\bms\b/, 'score monitors show scores, not milliseconds')
      assert.deepEqual(await sectionOrder(page), ['reports', 'trend', 'availability', 'events', 'settings'], 'reports come right after the summary')
      assert.equal(await page.getByTestId('report-empty-state').count(), 0)
      assert.equal(await page.locator('[data-latest="true"]').count(), 2, 'each panel marks its latest report')
      await page.screenshot({path:'.data/validation-logs/monitor-detail-wsa-desktop.png', fullPage:true})
      await page.evaluate(() => { document.documentElement.classList.add('dark'); document.documentElement.classList.remove('light') })
      await page.waitForTimeout(400)
      await page.screenshot({path:'.data/validation-logs/monitor-detail-wsa-desktop-dark.png', fullPage:true})
      await page.evaluate(() => { document.documentElement.classList.remove('dark'); document.documentElement.classList.add('light') })
      await page.setViewportSize({width:390, height:900})
      await page.waitForTimeout(400)
      assert.ok(await noHorizontalScroll(page), 'no horizontal scroll at 390px (wsa)')
      await page.screenshot({path:'.data/validation-logs/monitor-detail-wsa-mobile.png', fullPage:true})
      await context.close()
    }

    // (c) 剛建好、還沒有報告的網站安全健檢：空狀態說明下一次排程＋立即檢查，不再重複三次「尚無報告」
    {
      const context = await loginContext(browser, identity, scope, 1280)
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(`${base}/monitors/${ids.wsaEmpty}`, {waitUntil:'networkidle'})
      const empties = page.getByTestId('report-empty-state')
      await empties.first().waitFor()
      assert.equal(await empties.count(), 2, 'one empty state per enabled part')
      assert.match(await empties.first().innerText(), /No website audit report yet/)
      assert.match(await empties.nth(1).innerText(), /No security scan report yet/)
      assert.match(await page.getByTestId('report-empty-schedule').first().innerText(), /next scheduled check will save the first report \(schedule: Every 1 d\)/)
      assert.equal(await page.getByTestId('report-empty-check-now').count(), 1, 'the explanation and button appear once, not per panel')
      assert.match(await page.getByTestId('detail-summary-status').innerText(), /PENDING\s*No checks yet/)
      // 窄的狀態卡（網站安全健檢的摘要列）裡 PENDING 不被拆字、也不溢出卡片
      const heroFits = await page.getByTestId('detail-summary-status').locator('.status-hero').evaluate(el => {
        const style = getComputedStyle(el)
        return el.getBoundingClientRect().height < parseFloat(style.fontSize) * 1.6 && el.scrollWidth <= el.clientWidth + 1
      })
      assert.ok(heroFits, 'the status word stays on one line inside its card')
      // 試跑結果結構化：攔下試跑 API 回固定結果
      await page.route('**/api/v1/monitors/test', route => route.fulfill({status:200, contentType:'application/json', body:JSON.stringify({ok:true, data:{status:0, ping:58, code:'SCAN_LOW', msg:'Check failed', detail:'Scan 58/100 (D) · high · 4 findings · top: Session cookie without Secure'}})}))
      await page.getByTestId('security-run-now').click()
      const trial = page.getByTestId('trial-result')
      await trial.waitFor()
      assert.equal((await trial.getByTestId('trial-result-score').innerText()).replace(/\s/g, ''), '58/100')
      assert.equal((await trial.getByTestId('trial-result-grade').innerText()).trim(), 'Grade D')
      assert.equal((await trial.getByTestId('trial-result-findings').innerText()).trim(), '4 findings')
      assert.equal((await trial.getByTestId('trial-result-top').innerText()).trim(), 'Most severe: Session cookie without Secure')
      await page.screenshot({path:'.data/validation-logs/monitor-detail-wsa-empty-desktop.png', fullPage:true})
      await page.evaluate(() => { document.documentElement.classList.add('dark'); document.documentElement.classList.remove('light') })
      await page.waitForTimeout(400)
      await page.screenshot({path:'.data/validation-logs/monitor-detail-wsa-empty-desktop-dark.png', fullPage:true})
      await page.evaluate(() => { document.documentElement.classList.remove('dark'); document.documentElement.classList.add('light') })
      await page.setViewportSize({width:390, height:900})
      await page.waitForTimeout(400)
      assert.ok(await noHorizontalScroll(page), 'no horizontal scroll at 390px (wsa empty)')
      await page.screenshot({path:'.data/validation-logs/monitor-detail-wsa-empty-mobile.png', fullPage:true})
      await context.close()
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
