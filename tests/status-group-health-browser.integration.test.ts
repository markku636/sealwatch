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
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
