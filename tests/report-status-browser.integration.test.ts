import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser triages the availability report by current status', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-status-ui')
    scope = await workspace(identity, 'Report status UI')
    const up = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Status up',type:'http',url:'http://127.0.0.1:1/',active:false,interval:60}))
    const down = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Status down',type:'http',url:'http://127.0.0.1:2/',active:false,interval:60}))
    const stale = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Status stale',type:'http',url:'http://127.0.0.1:3/',active:false,interval:60}))
    const pending = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Status pending',type:'http',url:'http://127.0.0.1:4/',active:false,interval:86400}))
    const now = Date.now()
    await prisma.monitorState.createMany({data:[
      {monitorId:up.data.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId, status:1, ping:5, checkCode:'OK', checkedAt:new Date(now), statusChangedAt:new Date(now)},
      {monitorId:down.data.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId, status:0, ping:5, checkCode:'TIMEOUT', checkedAt:new Date(now), statusChangedAt:new Date(now)},
      {monitorId:stale.data.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId, status:1, ping:5, checkCode:'OK', checkedAt:new Date(now-24*3600_000), statusChangedAt:new Date(now-24*3600_000)},
    ]})
    // 建立時先停用、寫好狀態後再啟用並把下次檢查排到明天：否則 worker 會同時檢查這些監控、寫同一批 monitor_states，
    // 全量跑時偶發 PostgreSQL deadlock（40P01），也可能把測試寫的狀態覆蓋掉。
    await prisma.monitor.updateMany({where:{id:{in:[up.data.id, down.data.id, stale.data.id, pending.data.id]}}, data:{active:true, nextCheckAt:new Date(now + 86400_000)}})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/reports`)
    await page.getByText('Status up').first().waitFor()

    const rows = page.locator('table tbody tr.hover-row')
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 4)
    const chips = page.getByLabel('Report status')
    assert.match(await chips.innerText(), /\d+/)

    await chips.getByRole('button').filter({hasText:/離線|Down/}).click()
    for (let i = 0; i < 20 && await rows.count() !== 2; i++) await page.waitForTimeout(100)
    assert.ok(await rows.count() >= 1 && await rows.count() <= 3, 'status filter applies to the table')

    await chips.getByRole('button').filter({hasText:/過期|Stale/}).click()
    await page.waitForTimeout(300)
    assert.ok(await rows.count() >= 1 && await rows.count() <= 3, 'stale filter narrows the table')

    const pendingChip = chips.getByRole('button').filter({hasText:/等待中|Pending/})
    assert.match(await pendingChip.innerText(), /:\s*1/, 'a monitor without a first check is counted as pending')
    await pendingChip.click()
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 1)
    assert.match(await rows.first().innerText(), /Status pending/)
    await page.waitForFunction(() => location.search.includes('status=pending'))
    await page.reload()
    await page.waitForFunction(() => document.querySelectorAll('table tbody tr.hover-row').length === 1)
    assert.match(await rows.first().innerText(), /Status pending/, 'the pending filter survives reload')

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', {name:/CSV/}).click()
    const download = await downloadPromise, stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    assert.match(csv, /"Current status"/)
    assert.match(csv, /Status pending/)
    assert.match(csv, /"Current status"/)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
