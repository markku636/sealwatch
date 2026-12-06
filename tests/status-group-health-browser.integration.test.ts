import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// P9-U9：狀態頁群組分頁顯示彙總狀態與「N 個離線／維護中」
test('status page group tabs show down and maintenance counts', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('status-group-health')
    scope = await workspace(identity, 'Status group health')
    const ids: number[] = []
    // push 型、長間隔：排程器不會在測試期間改掉我們寫入的狀態
    for (let i = 1; i <= 5; i++) ids.push((await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:`Health M-${i}`, type:'push', active:true, interval:86400}))).data.id)
    const slug = 'group-health-' + Date.now()
    await data(await request('/api/v1/status-pages', 'POST', identity, scope, {slug, title:'Group health'}))
    await data(await request(`/api/v1/status-pages/${slug}`, 'PUT', identity, scope, {publicGroupList: [
      {id: 0, name: 'API', monitorList: ids.slice(0, 3).map(id => ({id}))},
      {id: 0, name: 'Web', monitorList: ids.slice(3).map(id => ({id}))},
    ]}))
    const now = new Date(), statuses = [0, 0, 3, 1, 1]
    for (const [i, id] of ids.entries()) {
      await prisma.monitorState.upsert({where: {monitorId: id},
        create: {monitorId: id, workspaceId: scope.workspaceId, environmentId: scope.environmentId, status: statuses[i]!, ping: 1, checkCode: 'test', checkedAt: now, statusChangedAt: now},
        update: {status: statuses[i]!, checkedAt: now}})
    }
    const feed = await data(await request(`/api/v1/status-pages/${slug}/monitors?page=1`))
    const tabs = feed.data.groupTabs as Array<{name: string, status: string, down: number, maintenance: number}>
    assert.deepEqual(tabs.map(t => [t.name, t.status, t.down, t.maintenance]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))), [['API', 'down', 2, 1], ['Web', 'up', 0, 0]])

    const page = await browser.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    await page.goto(`${base}/status/${slug}`)
    const badge = page.getByTestId('group-down-count')
    await badge.waitFor()
    assert.equal(await badge.count(), 1, 'only the API group shows a down badge')
    assert.match(await badge.innerText(), /2 down/)
    assert.match(await page.getByTestId('group-maintenance-count').innerText(), /1 in maintenance/)
    // 頁首摘要卡：整個狀態頁（兩個群組）的狀態，而不是本頁心跳（還沒有心跳）
    assert.equal(await page.getByTestId('summary-total').innerText(), '5')
    assert.equal(await page.getByTestId('summary-up').innerText(), '2')
    assert.equal(await page.getByTestId('summary-down').innerText(), '2')
    await page.screenshot({path:'.data/validation-logs/status-group-health.png'})

    // P9-U8：只看異常 —— API 只回異常監控、群組數量跟著變、摘要卡仍是整頁
    const problems = await data(await request(`/api/v1/status-pages/${slug}/monitors?page=1&problems=1`))
    const problemTabs = (problems.data.groupTabs as Array<{name: string, count: number, total: number}>).map(t => [t.name, t.count, t.total]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    assert.deepEqual(problemTabs, [['API', 3, 3], ['Web', 0, 2]])
    // 重新載入資料時不卸載整頁：搜尋框打字不失焦、內容節點保持同一個
    await page.evaluate(() => { (window as any).__content = document.querySelector('[data-testid=status-page-content]') })
    const searchBox = page.getByRole('searchbox', {name: 'Search monitors'})
    await searchBox.click()
    await page.keyboard.type('Health', {delay: 80})
    await page.waitForTimeout(800)
    assert.equal(await searchBox.inputValue(), 'Health')
    assert.ok(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Search monitors'), 'search box keeps focus while results reload')
    assert.ok(await page.evaluate(() => (window as any).__content === document.querySelector('[data-testid=status-page-content]')), 'page content is not torn down by reloads')
    await searchBox.fill('')
    await page.waitForTimeout(500)

    const toggle = page.getByTestId('problems-only-toggle')
    await toggle.click()
    await page.waitForFunction(() => location.search.includes('problems=1'))
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
    // 群組依 weight、再依 id 排序（同 weight 時順序固定）：API 先、Web 後。切到 Web：沒有異常 → 空狀態，摘要卡仍是整頁
    assert.match(await page.locator('.group-tab, button').filter({hasText: /^\s*(API|Web)/}).first().innerText(), /API/)
    await page.locator('button', {hasText: /^\s*Web/}).first().click()
    await page.waitForFunction(() => location.search.includes('group='))
    await page.getByTestId('problems-empty').waitFor()
    assert.equal(await page.getByTestId('summary-total').innerText(), '5', 'summary cards stay page-wide')
    // 分享連結：重新載入仍是「只看異常」；切到 API 群組只列出 3 個異常監控
    await page.reload()
    await page.getByTestId('problems-only-toggle').waitFor()
    assert.equal(await page.getByTestId('problems-only-toggle').getAttribute('aria-pressed'), 'true')
    await page.getByTestId('problems-empty').waitFor()
    await page.locator('button', {hasText: /^\s*API/}).first().click()
    await page.getByText('Health M-1', {exact: true}).waitFor()
    for (const name of ['Health M-2', 'Health M-3']) assert.equal(await page.getByText(name, {exact: true}).count(), 1, name)
    assert.equal(await page.getByTestId('problems-empty').count(), 0)
    assert.match(page.url(), /problems=1/)
    await page.screenshot({path:'.data/validation-logs/status-problems-only.png'})

    // P9-U10 版面密度＋P9-U9 記住摺疊：都存在瀏覽器，重新整理後還原
    assert.equal(await page.locator('.status-monitor-card.compact').count(), 0)
    await page.getByTestId('density-toggle').click()
    await page.locator('.status-monitor-card.compact').first().waitFor()
    const collapse = page.locator('.group-collapse').first()
    assert.equal(await collapse.getAttribute('aria-expanded'), 'true')
    await collapse.click()
    assert.equal(await collapse.getAttribute('aria-expanded'), 'false')
    await page.reload()
    await page.getByTestId('density-toggle').waitFor()
    await page.waitForFunction(() => document.querySelector('.group-collapse')?.getAttribute('aria-expanded') === 'false')
    assert.equal(await page.getByTestId('density-toggle').getAttribute('aria-pressed'), 'true')
    await page.locator('.group-collapse').first().click()
    await page.locator('.status-monitor-card.compact').first().waitFor()
    await page.screenshot({path:'.data/validation-logs/status-compact.png'})

    // 公開頁繁中：/zh-TW/status/<slug> 的橫幅、摘要卡、搜尋、只看異常都已翻譯
    await page.goto(`${base}/zh-TW/status/${slug}`)
    await page.getByTestId('summary-total').waitFor()
    const body = await page.locator('body').innerText()
    for (const text of ['部分系統中斷', '目前正常', '目前離線', '24 小時可用率（平均）', '只看異常', '自動更新', '技術支援']) assert.ok(body.includes(text), `zh-TW page shows ${text}`)
    for (const text of ['Partial System Outage', 'Up now', 'Down now', 'Only problems', 'Powered by']) assert.ok(!body.includes(text), `zh-TW page has no English "${text}"`)
    assert.equal(await page.getByRole('searchbox').getAttribute('placeholder'), '搜尋監測器…')
    await page.screenshot({path:'.data/validation-logs/status-zh-tw.png'})
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
