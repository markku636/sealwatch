import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'
import {redactSharePayload} from '../server/utils/shared-snapshot'

const site = (url: string, score: number) => ({url, uptime:{monitorName:'Internal prod API', uptime:99.9, avgPing:120, downtimeMs:0, coverage:1},
  audit:{score, grade:score >= 90 ? 'A' : 'C', durationMs:400, finalUrl:`${url}?token=SECRET123`, checks:[{id:'tls', label:'TLS certificate', status:'pass', summary:'valid'}]}})

// C11：唯讀分享連結——建立、公開讀取（不需登入）、去敏感、撤銷與權限
test('site compare share links are public, redacted, revocable and scoped', {timeout:90000}, async () => {
  let owner: Identity | undefined, viewer: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    assert.deepEqual(redactSharePayload({a:'see https://x.example/p?q=1#h', monitorName:'secret'}), {a:'see https://x.example/p', monitorName:'monitored'})
    owner = await user('share-owner'); scope = await workspace(owner, 'Share')
    viewer = await user('share-viewer')
    await prisma.workspaceMember.create({data:{workspaceId:scope.workspaceId, userId:viewer.id, role:'viewer'}})
    const body = {kind:'site-compare', title:'mine.example vs rival.example', ttlDays:7, payload:{baselineIndex:0, sites:[site('https://mine.example/', 72), site('https://rival.example/', 95)]}}
    assert.equal((await request('/api/v1/shares', 'POST', viewer, scope, body)).status, 403, 'viewers cannot share')
    assert.equal((await request('/api/v1/shares', 'POST', owner, scope, {...body, ttlDays:3})).status, 400, 'only 1/7/30/90 days')
    const stale = await prisma.sharedSnapshot.create({data:{token:'s'.repeat(32), workspaceId:scope.workspaceId, createdBy:owner.id, kind:'site-compare', title:'old', payload:{}, expiresAt:new Date(Date.now() - 8 * 86_400_000)}})
    const created = (await data(await request('/api/v1/shares', 'POST', owner, scope, body))).data
    assert.equal(await prisma.sharedSnapshot.count({where:{id:stale.id}}), 0, 'snapshots expired over 7 days are purged')
    assert.match(created.token, /^[A-Za-z0-9_-]{32}$/)
    assert.ok(new Date(created.expiresAt).getTime() - Date.now() > 6.9 * 86_400_000)

    // 公開讀取：不帶任何 cookie
    const publicRead = await fetch(`${base}/api/public/shares/${created.token}`)
    assert.equal(publicRead.status, 200)
    assert.equal(publicRead.headers.get('x-robots-tag'), 'noindex, nofollow')
    const snapshot = (await publicRead.json()).data
    const json = JSON.stringify(snapshot)
    assert.ok(!json.includes('SECRET123'), 'query strings are stripped')
    assert.ok(!json.includes('Internal prod API'), 'internal monitor names are hidden')
    assert.equal(snapshot.payload.sites[1].audit.score, 95)
    assert.equal((await fetch(`${base}/api/public/shares/${'x'.repeat(32)}`)).status, 404)
    assert.equal((await fetch(`${base}/api/public/shares/short`)).status, 404)
    const listed = (await data(await request('/api/v1/shares', 'GET', viewer, scope))).data
    assert.equal(listed.length, 1)

    // 公開頁（沒登入的瀏覽器）
    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage()
    await page.goto(`${base}/share/${created.token}`, {waitUntil:'networkidle'})
    assert.equal((await page.getByTestId('share-title').innerText()).trim(), 'mine.example vs rival.example')
    const table = page.getByTestId('site-compare-table')
    assert.match(await table.locator('tr', {hasText:'Website audit score'}).innerText(), /72 \(C\)[\s\S]*95 \(A\)/)
    assert.match(await table.locator('tr', {hasText:'Monitored as'}).innerText(), /monitored/)
    assert.ok(!page.url().includes('/login'), 'no login required')
    await page.screenshot({path:'.data/validation-logs/shared-compare.png', fullPage:true})

    // 撤銷後立即失效；別的工作區不能撤銷
    assert.equal((await request(`/api/v1/shares/${created.token}`, 'DELETE', viewer, scope)).status, 403)
    await data(await request(`/api/v1/shares/${created.token}`, 'DELETE', owner, scope))
    assert.equal((await fetch(`${base}/api/public/shares/${created.token}`)).status, 404)
    await page.goto(`${base}/share/${created.token}`, {waitUntil:'networkidle'})
    await page.getByTestId('share-missing').waitFor()
  } finally {
    await browser.close()
    await cleanup([owner, viewer].filter(Boolean) as Identity[], scope ? [scope] : [])
  }
})
