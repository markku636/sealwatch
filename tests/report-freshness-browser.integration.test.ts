import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser shows and sorts report last-checked freshness', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-freshness-ui')
    scope = await workspace(identity, 'Report freshness UI')
    const fresh = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Fresh monitor',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const old = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Old monitor',type:'http',url:'http://127.0.0.1:2/',active:false}))
    const hourly = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Hourly monitor',type:'http',url:'http://127.0.0.1:3/',active:false,interval:3600}))
    const overdue = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Overdue monitor',type:'http',url:'http://127.0.0.1:4/',active:false,interval:60}))
    const now = Date.now()
    await prisma.monitorState.createMany({data:[
      {monitorId:fresh.data.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId, status:1, ping:5, checkCode:'OK', checkedAt:new Date(now-60000), statusChangedAt:new Date(now-60000)},
      {monitorId:old.data.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId, status:1, ping:5, checkCode:'OK', checkedAt:new Date(now-4*3600_000), statusChangedAt:new Date(now-4*3600_000)},
      {monitorId:hourly.data.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId, status:1, ping:5, checkCode:'OK', checkedAt:new Date(now-40*60000), statusChangedAt:new Date(now-40*60000)},
      {monitorId:overdue.data.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId, status:1, ping:5, checkCode:'OK', checkedAt:new Date(now-40*60000), statusChangedAt:new Date(now-40*60000)},
    ]})
    // 建立時先暫停、寫入狀態後再啟用並把下次檢查排到明天：避免 worker 在測試寫入前搶先產生狀態（全套測試時會撞唯一鍵）
    await prisma.monitor.updateMany({where:{id:{in:[fresh.data.id, old.data.id, hourly.data.id, overdue.data.id]}}, data:{active:true, nextCheckAt:new Date(now + 86_400_000)}})

    const context = await browser.newContext({viewport:{width:1280,height:900}, timezoneId:'Asia/Taipei'})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports`)
    await page.getByText('Fresh monitor').first().waitFor()
    const rows = page.locator('table tbody tr.hover-row')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 4)
    const text = await rows.allInnerTexts().then(values => values.join('\n'))
    assert.match(text, /ago|just now|小時|分鐘/)
    const checkedIndex = (await page.locator('thead th').allInnerTexts()).findIndex(label => /Last checked|最後檢查/.test(label))
    assert.ok(checkedIndex >= 0)
    const freshCell = rows.filter({hasText:'Fresh monitor'}).locator('td').nth(checkedIndex)
    const oldCell = rows.filter({hasText:'Old monitor'}).locator('td').nth(checkedIndex)
    assert.match(await freshCell.locator('span').first().innerText(), /just now|1m ago|剛才|1 分鐘前/, 'a one-minute-old check is not reported as hours old in UTC+8')
    assert.match(await oldCell.locator('span').first().innerText(), /4h ago|4 小時前/)
    assert.match(await freshCell.locator('span').first().getAttribute('title') || '', /Z/, 'the tooltip keeps the UTC instant')
    const hourlyCell = rows.filter({hasText:'Hourly monitor'}).locator('td').nth(checkedIndex).locator('span').first()
    const overdueCell = rows.filter({hasText:'Overdue monitor'}).locator('td').nth(checkedIndex).locator('span').first()
    assert.match(await hourlyCell.getAttribute('class') || '', /green/, '40 minutes is fresh for an hourly monitor')
    assert.match(await overdueCell.getAttribute('class') || '', /red/, '40 minutes is stale for a default-interval monitor')

    const header = page.locator('th[aria-sort]').filter({hasText:/Last checked|最後檢查/})
    assert.equal(await header.count(), 1)
    await header.locator('button').click()
    await page.waitForTimeout(150)
    assert.ok((await header.getAttribute('aria-sort')) === 'ascending' || (await header.getAttribute('aria-sort')) === 'descending', 'sort direction is reflected on the header')

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.match(csv, /"Last checked"/)
    assert.match(csv, /\d{4}-\d{2}-\d{2}T[\d:.]+Z/, 'CSV keeps the full UTC timestamp')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
