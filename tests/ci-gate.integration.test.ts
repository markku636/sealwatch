import {test} from 'node:test'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// D7：CI/CD 部署閘門——API key（write）呼叫、立即重跑、等結果
test('ci gate reruns monitors and reports pass or fail', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  try {
    identity = await user('ci-gate')
    scope = await workspace(identity, 'CI gate')
    const s = scope
    // 子監控是 push、長間隔：狀態由測試寫入；被閘門重跑的是組合監控（只讀子監控狀態，不對外連線）
    const kids: number[] = []
    for (const name of ['Web', 'API']) kids.push((await data(await request('/api/v1/monitors', 'POST', identity, s, {name, type:'push', active:true, interval:86400}))).data.id)
    const setStates = async (statuses: number[]) => {
      const now = new Date()
      for (const [i, id] of kids.entries()) await prisma.monitorState.upsert({where:{monitorId:id},
        create:{monitorId:id, workspaceId:s.workspaceId, environmentId:s.environmentId, status:statuses[i]!, ping:1, checkCode:'test', checkedAt:now, statusChangedAt:now},
        update:{status:statuses[i]!, checkedAt:now}})
    }
    await setStates([1, 1])
    const composite = (await data(await request('/api/v1/monitors', 'POST', identity, s, {name:'Release', type:'composite', active:true, interval:86400, body:JSON.stringify({children:kids, rule:'all'})}))).data.id
    const paused = (await data(await request('/api/v1/monitors', 'POST', identity, s, {name:'Paused', type:'composite', active:false, interval:86400, body:JSON.stringify({children:kids})}))).data.id
    // 首輪排程跑完，避免和閘門搶
    for (let i = 0; i < 60 && !await prisma.monitorState.findUnique({where:{monitorId:composite}}); i++) await new Promise(r => setTimeout(r, 250))
    const tag = await prisma.tag.create({data:{workspaceId:s.workspaceId, name:'release-gate', color:'#000000', userId:identity.id}})
    await prisma.monitorTag.create({data:{monitorId:composite, tagId:tag.id}})

    const writeKey = (await data(await request('/api/v1/api-keys', 'POST', identity, s, {name:'ci', scope:'write'}))).key
    const readKey = (await data(await request('/api/v1/api-keys', 'POST', identity, s, {name:'ro', scope:'read'}))).key
    const gate = (body: unknown, key = writeKey) => fetch(base + '/api/v1/ci/gate', {method:'POST', signal:AbortSignal.timeout(60000),
      headers:{'content-type':'application/json', 'x-api-key':key}, body:JSON.stringify(body)})

    assert.equal((await gate({tag:'release-gate'}, readKey)).status, 403, 'read keys cannot trigger checks')
    assert.equal((await gate({})).status, 400)
    assert.equal((await gate({monitorIds:[composite, 999999]})).status, 404)
    assert.equal((await gate({tag:'no-such-tag'})).status, 404)

    // 全部正常 → passed
    const before = Date.now()
    const ok = await data(await gate({tag:'release-gate', timeoutSeconds:30}))
    assert.equal(ok.passed, true, JSON.stringify(ok))
    assert.equal(ok.results.length, 1)
    assert.equal(ok.results[0].outcome, 'up')
    assert.ok(new Date(ok.results[0].checkedAt).getTime() >= before - 1500, 'result is a fresh check')

    // 子監控離線 → 重跑後 DOWN、帶檢查碼、passed=false；暫停中的也算未通過
    await setStates([1, 0])
    const bad = await data(await gate({monitorIds:[composite, paused], timeoutSeconds:30}))
    assert.equal(bad.passed, false)
    assert.equal(bad.failed, 2)
    const row = bad.results.find((r: any) => r.id === composite)
    assert.equal(row.outcome, 'down')
    assert.equal(row.checkCode, 'COMPOSITE_RULE_FAILED')
    assert.equal(bad.results.find((r: any) => r.id === paused).outcome, 'paused')

    // push 監控不由排程器檢查 → 不能當閘門
    assert.equal((await gate({monitorIds:[kids[0]]})).status, 400)

    // CLI 對真的伺服器：子監控離線 → 退出碼 1、印出 FAIL 行
    const cli = spawnSync(process.execPath, ['scripts/sealwatch-ci.mjs', '--url', base, '--monitor', String(composite), '--timeout', '30'],
      {env:{...process.env, SEALWATCH_API_KEY:writeKey}, encoding:'utf8', timeout:60000})
    assert.equal(cli.status, 1, cli.stderr)
    assert.match(cli.stdout, /^FAIL\s+\d+\s+Release\s+down\s+COMPOSITE_RULE_FAILED$/m)
  } finally {
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
