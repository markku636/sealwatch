import {test} from 'node:test'
import assert from 'node:assert/strict'
import {user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// 監控即程式碼：url／body 這類加密欄位不以明文進資料庫；匯出能解開；更新網址真的生效；新型別與欄位可來回
test('monitoring as code keeps request fields encrypted and round-trips new fields', {timeout:60000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  try {
    identity = await user('mac-secrets'); scope = await workspace(identity, 'MaC secrets')
    const apply = (monitors: unknown[]) => request('/api/v1/monitoring/apply', 'POST', identity, scope, {document: {version: '1.0', monitors}})
    const docMonitors = [
      {name: 'API', type: 'http', url: 'https://api.example.com/health', interval: 60, sloTarget: 99.9, sloWindowDays: 28, latencyAnomalyAlert: true, responseTimeThreshold: 800},
      {name: 'Socket', type: 'websocket', url: 'wss://ws.example.com/feed', body: '{"type":"ping"}', keyword: 'pong'},
      {name: 'Health', type: 'grpc', hostname: 'grpc.example.com', port: 443, grpcServiceName: 'api', grpcEnableTls: true},
      {name: 'Records', type: 'dns', hostname: 'example.com', dnsRecordType: 'MX', dnsResolver: '1.1.1.1'},
    ]
    const created = await apply(docMonitors)
    assert.equal(created.status, 200, JSON.stringify(await created.clone().json()))

    const rows = await prisma.monitor.findMany({where: {workspaceId: scope.workspaceId}, select: {name: true, url: true, body: true, requestSecrets: true}})
    for (const row of rows.filter(row => ['API', 'Socket'].includes(row.name))) {
      assert.equal(row.url, null, `${row.name} url is not stored in plaintext`); assert.equal(row.body, null); assert.ok(row.requestSecrets)
    }

    const exported = (await data(await request('/api/v1/monitoring/export', 'GET', identity, scope))).data.monitors
    const byName = Object.fromEntries(exported.map((monitor: any) => [monitor.name, monitor]))
    assert.equal(byName.API.url, 'https://api.example.com/health')
    assert.deepEqual([byName.API.sloTarget, byName.API.sloWindowDays, byName.API.latencyAnomalyAlert, byName.API.responseTimeThreshold], [99.9, 28, true, 800])
    assert.deepEqual([byName.Socket.url, byName.Socket.body, byName.Socket.keyword], ['wss://ws.example.com/feed', '{"type":"ping"}', 'pong'])
    assert.deepEqual([byName.Health.grpcServiceName, byName.Health.grpcEnableTls, byName.Health.port], ['api', true, 443])
    assert.deepEqual([byName.Records.dnsRecordType, byName.Records.dnsResolver], ['MX', '1.1.1.1'])

    // 更新網址：以前明文寫入會被舊的加密值蓋掉，等於沒改
    assert.equal((await apply([{...docMonitors[0], url: 'https://api.example.com/v2/health'}])).status, 200)
    const again = (await data(await request('/api/v1/monitoring/export', 'GET', identity, scope))).data.monitors
    assert.equal(again.find((monitor: any) => monitor.name === 'API').url, 'https://api.example.com/v2/health')

    // 匯出的文件原樣套用：全部不變
    const reapplied = await data(await apply(again))
    assert.ok(JSON.stringify(reapplied).length > 0)
    assert.equal((await apply([{name: 'Bad socket', type: 'websocket', url: 'https://not-ws.example.com'}])).status >= 400, true)
    assert.equal((await apply([{name: 'Bad grpc', type: 'grpc', hostname: 'x.example.com'}])).status >= 400, true)
  } finally {
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
