import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'
import {monthKey,parseMonth,shiftMonth} from '../shared/incident-month'

// P9-U12：事件歷史依月分頁，含已取消釘選的事件
test('status page incident history pages by month', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('incident-history')
    scope = await workspace(identity, 'Incident history')
    const slug = 'history-' + Date.now()
    const created = await data(await request('/api/v1/status-pages', 'POST', identity, scope, {slug, title:'History page'}))
    const pageId = created.data?.id ?? (await prisma.statusPage.findUniqueOrThrow({where: {slug}})).id
    const now = monthKey(new Date()), prev = shiftMonth(now, -1), old = shiftMonth(now, -4)
    const at = (month: string, day: number) => new Date(parseMonth(month)!.start.getTime() + (day - 1) * 86_400_000 + 3_600_000)
    await prisma.incident.createMany({data: [
      {statusPageId: pageId, title: 'Current pinned', content: 'now', pin: true, impact: 'partial', createdAt: new Date()},
      {statusPageId: pageId, title: 'Prev resolved A', content: 'a', pin: false, impact: 'major', createdAt: at(prev, 20)},
      {statusPageId: pageId, title: 'Prev resolved B', content: 'b', pin: false, createdAt: at(prev, 3)},
      {statusPageId: pageId, title: 'Old resolved', content: 'c', pin: false, createdAt: at(old, 10)},
    ]})

    const api = await data(await request(`/api/v1/status-pages/${slug}/incidents/history?month=${prev}`))
    assert.equal(api.data.month, prev)
    assert.deepEqual(api.data.incidents.map((i: any) => i.title), ['Prev resolved A', 'Prev resolved B'], 'unpinned incidents of that month, newest first')
    assert.equal(api.data.older, old, 'skips empty months')
    assert.equal(api.data.newer, now)
    const fallback = await data(await request(`/api/v1/status-pages/${slug}/incidents/history?month=2026-13`))
    assert.equal(fallback.data.month, now, 'invalid month falls back to the latest month with incidents')

    // 公開端點，但守同一套可見性：未發佈 → 404（也不洩漏事件）
    await prisma.statusPage.update({where: {id: pageId}, data: {published: false}})
    assert.equal((await request(`/api/v1/status-pages/${slug}/incidents/history`)).status, 404)
    await prisma.statusPage.update({where: {id: pageId}, data: {published: true}})

    const page = await browser.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    await page.goto(`${base}/status/${slug}`)
    const section = page.getByTestId('incident-history')
    await section.waitFor()
    // 本月只有頂部那則釘選事件 → 歷史不重複列出
    await page.getByTestId('incident-history-empty').waitFor()
    assert.equal(await page.getByTestId('incident-history-newer').isDisabled(), true)
    await page.getByTestId('incident-history-older').click()
    await page.waitForFunction(m => location.search.includes('incidents=' + m), prev)
    await page.getByText('Prev resolved A').waitFor()
    assert.equal(await page.getByTestId('incident-history-item').count(), 2)
    await page.getByTestId('incident-history-older').click()
    await page.getByText('Old resolved').waitFor()
    assert.equal(await page.getByTestId('incident-history-older').isDisabled(), true)
    // 分享連結直接開到那個月
    await page.goto(`${base}/zh-TW/status/${slug}?incidents=${prev}`)
    await page.getByText('Prev resolved B').waitFor()
    assert.match(await page.getByTestId('incident-history-month').innerText(), /年/)
    // 置頂事件的相對時間跟著語系（舊版 dayjs fromNow 固定英文 "a few seconds ago"）
    const pinnedText = await page.locator('body').innerText()
    assert.doesNotMatch(pinnedText, /seconds ago|minutes ago|a few/)
    assert.match(pinnedText, /現在|秒|分鐘前/)
    await page.screenshot({path:'.data/validation-logs/status-incident-history.png', fullPage: true})
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
