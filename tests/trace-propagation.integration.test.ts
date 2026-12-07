import {test} from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// D10：HTTP 檢查帶 W3C traceparent；設定只限平台管理員；使用者自訂的不覆寫
test('http checks propagate trace context when enabled', {timeout:90000}, async () => {
  let admin: Identity | undefined, member: Identity | undefined, scope: Scope | undefined
  const seen: (string | undefined)[] = []
  const server = http.createServer((req, res) => { seen.push(req.headers.traceparent as string | undefined); res.end('ok') })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as any).port}`
  try {
    admin = await user('trace-admin')
    await prisma.user.update({where:{id:admin.id}, data:{platformAdmin:true}})
    member = await user('trace-member')
    scope = await workspace(admin, 'Trace')
    const settings = (body: unknown, who: Identity) => request('/api/settings/general', 'POST', who, undefined, body)

    assert.equal((await settings({tracePropagation:true}, member)).status, 403, 'only platform admins change tracing')
    assert.equal((await settings({traceUrlTemplate:'https://tempo.example/trace/'}, admin)).status, 400)
    assert.equal((await settings({traceUrlTemplate:'javascript:{traceId}'}, admin)).status, 400)
    await data(await settings({tracePropagation:true, traceUrlTemplate:'https://tempo.example/trace/{traceId}'}, admin))
    const saved = await data(await request('/api/settings/general', 'GET', admin))
    assert.equal(saved.tracePropagation, true)
    assert.equal(saved.traceUrlTemplate, 'https://tempo.example/trace/{traceId}')

    const trial = async (headers: Record<string, string> = {}) =>
      (await data(await request('/api/v1/monitors/test', 'POST', admin, scope, {name:'trace', type:'http', url:origin + '/', headers, active:false}))).data
    const on = await trial()
    assert.equal(on.status, 1)
    assert.match(seen.at(-1) || '', /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/)
    assert.equal(on.traceId, seen.at(-1)!.slice(3, 35), 'result carries the trace id that was sent')
    assert.equal(on.traceUrl, `https://tempo.example/trace/${on.traceId}`)

    const mine = '00-' + '1'.repeat(32) + '-' + '2'.repeat(16) + '-01'
    const custom = await trial({traceparent:mine})
    assert.equal(seen.at(-1), mine, 'a monitor traceparent is not replaced')
    assert.equal(custom.traceId, '1'.repeat(32))

    // 排程檢查：心跳記下 trace id、時間分段；事件 API 依範本補 traceUrl；CSV 帶 trace_id
    const created = (await data(await request('/api/v1/monitors', 'POST', admin, scope, {name:'traced', type:'http', url:origin + '/scheduled', interval:20, active:true}))).data
    let beat: any
    for (let attempt = 0; attempt < 60 && !beat; attempt++) {
      beat = (await data(await request(`/api/v1/monitors/${created.id}/heartbeats?limit=5`, 'GET', admin, scope))).data.find((row: any) => row.traceId)
      if (!beat) await new Promise(resolve => setTimeout(resolve, 500))
    }
    assert.ok(beat, 'a scheduled heartbeat carries the trace id')
    assert.match(beat.traceId, /^[0-9a-f]{32}$/)
    assert.ok(seen.some(header => header?.slice(3, 35) === beat.traceId), 'the stored trace id is the one sent to the target')
    assert.equal(beat.traceUrl, `https://tempo.example/trace/${beat.traceId}`)
    assert.equal(typeof beat.timing?.ttfb, 'number')
    const csv = await (await request(`/api/v1/monitors/${created.id}/export-heartbeats`, 'GET', admin, scope)).text()
    assert.match(csv.split('\n')[0]!, /,trace_id$/)
    assert.ok(csv.includes(beat.traceId))
    await request(`/api/v1/monitors/${created.id}/pause`, 'POST', admin, scope, {})

    await data(await settings({tracePropagation:false}, admin))
    const off = await trial()
    assert.equal(seen.at(-1), undefined, 'no header when disabled')
    assert.equal(off.traceId, undefined)
  } finally {
    await prisma.setting.deleteMany({where:{key:{in:['tracePropagation', 'traceUrlTemplate']}}})
    server.close()
    await cleanup([admin, member].filter(Boolean) as Identity[], scope ? [scope] : [])
  }
})
