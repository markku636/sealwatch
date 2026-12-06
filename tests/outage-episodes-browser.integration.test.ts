import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser marks an ongoing outage without changing completed MTTR', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('outage-ongoing-ui')
    scope = await workspace(identity, 'Outage ongoing UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Ongoing outage target',type:'http',url:'http://127.0.0.1:1/',active:false,interval:60}))
    const now = Date.now()
    await prisma.heartbeat.createMany({data:[
      {monitorId:monitor.data.id, status:0, time:new Date(now-6*60000), coverageSeconds:60, ping:5, checkCode:'EARLY'},
      {monitorId:monitor.data.id, status:0, time:new Date(now-5*60000), coverageSeconds:60, ping:5},
      {monitorId:monitor.data.id, status:1, time:new Date(now-4*60000), coverageSeconds:60, ping:5},
    ]})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.getByText('Ongoing outage target').first().waitFor()
    const panel = page.getByLabel('Outage episodes')
    await panel.getByText('MTTR').waitFor()
    const before = (await panel.innerText()).match(/MTTR:\s*(\S+)/)?.[1]
    assert.ok(before, 'a completed MTTR is shown')
    assert.equal(await panel.getByText(/Ongoing|進行中/).count(), 0)

    await prisma.heartbeat.createMany({data:[
      {monitorId:monitor.data.id, status:0, time:new Date(now-2*60000), coverageSeconds:60, ping:5, checkCode:'LATE'},
      {monitorId:monitor.data.id, status:0, time:new Date(now-1*60000), coverageSeconds:60, ping:5},
    ]})
    await page.reload()
    await page.getByText('Ongoing outage target').first().waitFor()
    // 等到重新載入後的資料真的畫出來（進行中標記＋MTTR）。原本等「沒有停機事件」消失，
    // 載入中那一刻也成立，負載高時會在 MTTR 出現前就讀文字（全量跑偶發失敗的原因）。
    await panel.getByText(/Ongoing|進行中/).first().waitFor()
    await panel.getByText('MTTR').waitFor()
    const after = (await panel.innerText()).match(/MTTR:\s*(\S+)/)?.[1]
    assert.equal(after, before, 'an ongoing outage does not change completed MTTR')
    assert.equal(await panel.getByText(/Ongoing|進行中/).count() >= 1, true, 'the open episode is marked as ongoing')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

test('browser summarizes outage episodes and MTTR on monitor detail', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('outage-episodes-ui')
    scope = await workspace(identity, 'Outage episodes UI')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Outage target',type:'http',url:'http://127.0.0.1:1/',active:true,interval:60}))
    const now = Date.now()
    const beats = [
      {minutesAgo:12, status:0, code:'TIMEOUT'}, {minutesAgo:11, status:0, code:'TIMEOUT'},
      {minutesAgo:10, status:1}, {minutesAgo:9, status:1},
      {minutesAgo:4, status:0, code:'CONNECTION_REFUSED'}, {minutesAgo:3, status:0, code:'CONNECTION_REFUSED'},
      {minutesAgo:2, status:0, code:'CONNECTION_REFUSED'}, {minutesAgo:1, status:1},
    ]
    await prisma.heartbeat.createMany({data:beats.map(beat => ({
      monitorId:monitor.data.id, status:beat.status, time:new Date(now - beat.minutesAgo*60000),
      coverageSeconds:60, ping:5, checkCode:beat.code || null,
    }))})
    await prisma.monitorState.create({data:{
      monitorId:monitor.data.id, workspaceId:scope.workspaceId, environmentId:scope.environmentId,
      status:1, ping:5, checkCode:'OK', checkedAt:new Date(now), statusChangedAt:new Date(now),
    }})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitor.data.id}`)
    await page.getByText('Outage target').first().waitFor()

    const panel = page.getByLabel('Outage episodes')
    await panel.getByText('MTTR').waitFor()
    const text = await panel.innerText()
    assert.match(text, /:\s*2/, 'two outage episodes are counted')
    assert.match(text, /\d+m/, 'durations are readable')
    const headers = (await panel.locator('thead th').allInnerTexts()).map(text => text.trim())
    assert.equal(headers.length, 4)
    assert.match(headers[2]!, /Checks|檢查數/)
    assert.match(headers[3]!, /Check code|檢查代碼/)
    const episodeRows = panel.locator('tbody tr')
    assert.equal(await episodeRows.count(), 2, 'latest two episodes are listed')
    const cells = await episodeRows.evaluateAll(rows => rows.map(row => Array.from(row.querySelectorAll('td')).map(cell => cell.textContent?.trim() || '')))
    assert.deepEqual(cells.map(row => row[2]).sort(), ['2','3'], 'DOWN check counts are shown, not codes')
    assert.ok(cells.some(row => row[3] === 'CONNECTION_REFUSED'), 'the error code has its own column')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})
