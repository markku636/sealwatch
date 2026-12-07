import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'
import {syncFindingStates} from '../server/services/security-scan/finding-lifecycle'

const finding = (key: string, severity = 'high', title = key) => ({key, rule: key.split('|')[0], category: 'headers', severity, title, detail: '', recommendation: '', location: {}, evidence: {}, cwe: [], refs: [], tags: []}) as any

// S2：安全發現生命週期——對帳寫進資料表、API 依狀態列出、分流需要編輯權限、UI 可接受風險
test('security finding lifecycle tracks, triages and shows findings', {timeout:120000}, async () => {
  let owner: Identity | undefined, viewer: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    owner = await user('lifecycle-owner')
    scope = await workspace(owner, 'Lifecycle')
    const monitorId = (await data(await request('/api/v1/monitors', 'POST', owner, scope, {name:'掃描', type:'security-scan', url:'https://scan.example.com/', active:false}))).data.id
    const monitor = {id:monitorId, workspaceId:scope.workspaceId, environmentId:scope.environmentId}
    const t0 = new Date('2026-12-01T00:00:00Z'), t1 = new Date('2026-12-02T00:00:00Z'), t2 = new Date('2026-12-03T00:00:00Z')
    await syncFindingStates(prisma, monitor, {findings:[finding('headers.csp|/', 'medium', 'CSP missing'), finding('cookies.secure|sid', 'high', 'Cookie without Secure')]}, t0)
    await syncFindingStates(prisma, monitor, {findings:[finding('headers.csp|/', 'high', 'CSP missing')]}, t1)
    await syncFindingStates(prisma, monitor, {findings:[finding('headers.csp|/', 'high', 'CSP missing'), finding('cookies.secure|sid', 'high', 'Cookie without Secure')]}, t2)

    const list = async (who: Identity, state = 'all') => data(await request(`/api/v1/monitors/${monitorId}/security-findings?state=${state}`, 'GET', who, scope))
    const all = await list(owner)
    assert.deepEqual(all.counts, {open:2, resolved:0, triaged:0})
    const csp = all.data.find((row: any) => row.rule === 'headers.csp')
    assert.equal(csp.severity, 'high', 'severity follows the latest report')
    assert.equal(csp.occurrences, 3)
    assert.equal(new Date(csp.firstSeenAt).toISOString(), t0.toISOString())
    const cookie = all.data.find((row: any) => row.rule === 'cookies.secure')
    assert.equal(cookie.reopenedCount, 1, 'fixed in t1, came back in t2')

    // 分流：檢視者不行；沒有說明不行；到期超過一年不行
    viewer = await user('lifecycle-viewer')
    await prisma.workspaceMember.create({data:{workspaceId:scope.workspaceId, userId:viewer.id, role:'viewer'}})
    const patch = (who: Identity, body: unknown, id = csp.id) => request(`/api/v1/monitors/${monitorId}/security-findings/${id}`, 'PATCH', who, scope, body)
    assert.equal((await patch(viewer, {triage:'accepted', note:'x'})).status, 403)
    assert.equal((await patch(owner, {triage:'accepted'})).status, 400)
    assert.equal((await patch(owner, {triage:'accepted', note:'x', expiresAt:new Date(Date.now() + 400 * 86_400_000).toISOString()})).status, 400)
    assert.equal((await patch(owner, {triage:'accepted', note:'x'}, 999999)).status, 404)
    await data(await patch(owner, {triage:'false_positive', note:'CSP is set by the CDN edge', expiresAt:new Date(Date.now() + 30 * 86_400_000).toISOString()}))
    assert.deepEqual((await list(owner)).counts, {open:1, resolved:0, triaged:1})

    // 下一份報告沒有 cookie → 已解決；分流的那筆仍是已分流
    await syncFindingStates(prisma, monitor, {findings:[finding('headers.csp|/', 'high', 'CSP missing')]}, new Date())
    const afterFix = await list(owner)
    assert.deepEqual(afterFix.counts, {open:0, resolved:1, triaged:1})
    assert.equal(afterFix.stats.resolvedCount, 1)
    assert.ok(afterFix.stats.mttrHours > 24, 'mean time to fix counts from first seen')

    // UI：已分流分頁看得到說明；改回未處理
    const context = await browser.newContext({viewport:{width:1280,height:1100}})
    await context.addCookies([...owner.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/${monitorId}`, {waitUntil:'networkidle'})
    const panel = page.getByTestId('finding-lifecycle')
    await panel.waitFor()
    // 短的中文名稱不會被按鈕列擠成直排
    const title = await page.getByTestId('monitor-title').boundingBox()
    assert.ok(title && title.width > title.height, `title box ${JSON.stringify(title)}`)
    await panel.getByTestId('lifecycle-tab-resolved').click()
    assert.match(await panel.innerText(), /Cookie without Secure[\s\S]*Resolved/)
    await panel.getByTestId('lifecycle-tab-triaged').click()
    assert.match(await panel.innerText(), /False positive[\s\S]*CSP is set by the CDN edge/)
    await page.screenshot({path:'.data/validation-logs/finding-lifecycle.png', fullPage:false})
    await panel.getByRole('button', {name:'Reopen'}).click()
    await panel.getByTestId('lifecycle-tab-open').click()
    await panel.getByTestId('lifecycle-row').first().waitFor()
    // 嚴重度徽章翻譯；S11：未解決的發現可複製成 issue（含首次／最後出現）
    assert.match(await panel.getByTestId('lifecycle-row').first().locator('.badge').first().innerText(), /^(Critical|High|Medium|Low|Info)$/)
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {origin: base})
    const row = panel.getByTestId('lifecycle-row').first()
    await row.locator('details summary').click()
    await row.getByTestId('finding-copy-issue').click()
    await row.getByTestId('finding-copy-issue').getByText('Copied').waitFor()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    assert.match(copied, /^# \[[A-Z]+\] [\s\S]*First seen [\s\S]*seen \d+ times\./)
    // 接受風險：表單要求說明
    await panel.getByTestId('lifecycle-accept').click()
    await panel.getByTestId('lifecycle-note').fill('Tracked in SEC-42')
    await panel.getByTestId('lifecycle-form').getByRole('button', {name:'Save'}).click()
    await panel.getByText('No findings in this state.').waitFor()
    const stored = await prisma.securityFindingState.findUniqueOrThrow({where:{id:csp.id}})
    assert.equal(stored.triage, 'accepted')
    assert.equal(stored.triageNote, 'Tracked in SEC-42')
    assert.ok(stored.triageExpiresAt && stored.triageExpiresAt.getTime() > Date.now() + 80 * 86_400_000, 'default expiry is 90 days')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await cleanup([owner, viewer].filter(Boolean) as Identity[], scope ? [scope] : [])
  }
})
