import {test} from 'node:test'
import assert from 'node:assert/strict'
import {user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'
import {evaluateLatencyAnomalies} from '../server/services/monitor/anomaly-alerts'
import {baselineHours} from '../shared/latency-baseline'

// D9：延遲比同時段平常慢才告警；開關關閉、分數型監控、正常延遲都不發；同一個 3 小時只發一次
test('latency anomaly alert: same-hour baseline, opt-in, deduplicated', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  try {
    identity = await user('anomaly'); scope = await workspace(identity, 'Anomaly')
    const later = new Date(Date.now() + 86_400_000)
    const make = async (name: string, extra: Record<string, unknown>) => (await data(await request('/api/v1/monitors', 'POST', identity, scope, {name, type:'http', url:`http://127.0.0.1:9/${name}`, ...extra}))).data
    const slow = await make('slow', {latencyAnomalyAlert:true})
    const off = await make('off', {latencyAnomalyAlert:false})
    const normal = await make('normal', {latencyAnomalyAlert:true})
    const dto = (await data(await request(`/api/v1/monitors/${slow.id}`, 'GET', identity, scope))).data
    assert.equal(dto.latencyAnomalyAlert, true)
    await prisma.monitor.updateMany({where:{id:{in:[slow.id, off.id, normal.id]}}, data:{nextCheckAt:later}})

    // 基準：過去 6 天、同一（UTC）小時，每天 5 筆 ~100 ms；最近 1 小時：slow／off 400 ms、normal 105 ms
    const now = new Date()
    const hour = baselineHours(now).at(-1)!
    const beats: any[] = []
    for (const monitor of [slow, off, normal]) {
      for (let day = 1; day <= 6; day++) {
        const base = new Date(now.getTime() - day * 86_400_000); base.setUTCHours(hour, 5, 0, 0)
        for (let i = 0; i < 5; i++) beats.push({monitorId:monitor.id, status:1, ping:95 + i * 3, time:new Date(base.getTime() + i * 60_000), coverageSeconds:60, timing:{dns:2, connect:5, tls:8, ttfb:80, download:5}})
      }
      const recentPing = monitor.id === normal.id ? 105 : 400
      for (let i = 1; i <= 5; i++) beats.push({monitorId:monitor.id, status:1, ping:recentPing + i, time:new Date(now.getTime() - i * 5 * 60_000), coverageSeconds:300, timing:{dns:2, connect:5, tls:8, ttfb:recentPing - 20, download:5}})
    }
    await prisma.heartbeat.createMany({data:beats})

    const channel = await prisma.notification.create({data:{name:'Anomaly channel', type:'webhook', active:true, isDefault:true, config:{url:'http://127.0.0.1:1/notify'}, workspaceId:scope.workspaceId, userId:identity.id}})
    assert.ok(channel.id)
    assert.equal(await evaluateLatencyAnomalies(prisma, now), 1, 'only the opted-in slow monitor alerts')
    const rows = await prisma.notificationOutbox.findMany({where:{workspaceId:scope.workspaceId, eventType:'latency-anomaly'}, select:{monitorId:true, payload:true}})
    assert.deepEqual(rows.map(row => row.monitorId), [slow.id])
    assert.match((rows[0]!.payload as any).detail, /slower than usual[\s\S]*40\d ms over the last hour vs 10\d ms normally/)
    // 請求分段：伺服器回應（TTFB）80 → 380 ms
    assert.match((rows[0]!.payload as any).detail, /Slowest change: Time to first byte \(server\) is 4\.8× slower \(\+300 ms\)/)
    assert.equal((rows[0]!.payload as any).phase, 'ttfb')
    assert.equal(await evaluateLatencyAnomalies(prisma, now), 0, 'deduplicated within the 3-hour bucket')

    // 分數型監控不適用（ping 是分數）
    const audit = await make('audit-score', {type:'website-security-audit', url:'https://audit.example/', body:'{}', latencyAnomalyAlert:true})
    await prisma.monitor.update({where:{id:audit.id}, data:{nextCheckAt:later}})
    assert.equal(await evaluateLatencyAnomalies(prisma, now), 0)
  } finally {
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})
