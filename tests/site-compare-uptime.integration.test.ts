import {test} from 'node:test'
import assert from 'node:assert/strict'
import {user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// C10：比對表的站若已有 HTTP 監控，回近 30 天可用率；只看自己的工作區／環境
test('site compare reads 30-day uptime for monitored sites in the current environment', {timeout:60000}, async () => {
  let owner: Identity | undefined, other: Identity | undefined, scope: Scope | undefined, otherScope: Scope | undefined
  try {
    owner = await user('cmp-uptime'); scope = await workspace(owner, 'Compare uptime')
    other = await user('cmp-uptime-other'); otherScope = await workspace(other, 'Other')
    const create = async (who: Identity, s: Scope, name: string, url: string) => (await data(await request('/api/v1/monitors', 'POST', who, s, {name, type:'http', url, active:false}))).data.id
    const home = await create(owner, scope, '我的首頁', 'https://mine.example/')
    await create(owner, scope, 'Mine pricing', 'https://mine.example/pricing')
    const rival = await create(owner, scope, 'Rival watch', 'https://rival.example/')
    await create(other, otherScope, 'Not yours', 'https://third.example/')
    const now = Date.now(), beats: any[] = []
    for (let i = 0; i < 20; i++) {
      beats.push({monitorId:home, status:1, time:new Date(now - (i + 1) * 3_600_000), ping:100 + i, coverageSeconds:7200, checkCode:'CHECK_OK'})
      beats.push({monitorId:rival, status:i < 2 ? 0 : 1, time:new Date(now - (i + 1) * 3_600_000), ping:300, coverageSeconds:7200, checkCode:i < 2 ? 'TIMEOUT' : 'CHECK_OK'})
    }
    await prisma.heartbeat.createMany({data:beats})

    const result = await data(await request('/api/v1/site-compare/uptime', 'POST', owner, scope, {urls:['https://mine.example', 'https://rival.example/blog', 'https://third.example/']}))
    const [mine, theirs, third] = result.data
    assert.equal(mine.monitor.name, '我的首頁', 'exact URL wins over a deeper path on the same origin')
    assert.equal(mine.monitor.exact, true)
    assert.equal(theirs.monitor.name, 'Rival watch')
    assert.equal(theirs.monitor.exact, false, 'same origin, different path')
    assert.equal(third.monitor, null, 'monitors of another workspace are invisible')
    assert.equal(typeof mine.uptime, 'number')
    assert.ok(mine.uptime > theirs.uptime, `${mine.uptime} > ${theirs.uptime}`)
    assert.ok(theirs.downtimeMs > 0)
    assert.equal((await request('/api/v1/site-compare/uptime', 'POST', owner, scope, {urls:['ftp://x']})).status, 400)
  } finally {
    await cleanup([owner, other].filter(Boolean) as Identity[], [scope, otherScope].filter(Boolean) as Scope[])
  }
})
