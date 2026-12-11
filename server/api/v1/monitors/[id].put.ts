import {fenceMonitorData} from '../../../utils/monitor-mutation'
import { toWebsiteSecurityAudit } from '../../../services/monitor/checkers/website-security-audit-checker'
import { assertWebSocketInput } from '../../../services/monitor/checkers/websocket-checker'
import { grpcHealthTarget } from '../../../services/monitor/checkers/grpc-health-checker'
import { assertCompositeConfig } from '../../../utils/composite-input'
import { assertBrunoSuiteConfig, assertBrunoSuiteInterval, syncBrunoSuiteLinks } from '../../../utils/bruno-suite-input'
import { BRUNO_SUITE_TYPE, buildBrunoSuiteBody } from '../../../../shared/bruno-suite-monitor'
// server/api/v1/monitors/[id].put.ts
import { Prisma } from '@prisma/client'
import { hydrateMonitor, monitorEditorDTO, monitorSecretUpdate } from '../../../utils/monitor-secrets'
import { startMonitorJob, stopMonitorJob } from '../../../services/monitor/scheduler'

import { createMonitorSchema } from '../../../utils/monitor-input'
const updateMonitorSchema = createMonitorSchema.partial()

export default defineEventHandler(async (event) => {
  const session = await requireRequestSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      message: 'Unauthorized'
    })
  }

  const id = parseInt(getRouterParam(event, 'id') || '')
  
  if (isNaN(id)) {
    throw createError({
      statusCode: 400,
      message: 'Invalid monitor ID'
    })
  }

  // Check if monitor exists and belongs to user
  const existingMonitor = await prisma.monitor.findFirst({
    where: { id, workspaceId: session.workspaceId, environmentId: session.environmentId }
  })

  if (!existingMonitor) {
    throw createError({
      statusCode: 404,
      message: 'Monitor not found'
    })
  }

  const body = await readBody(event)
  
  // Validate input
  const result = updateMonitorSchema.safeParse(body)
  if (!result.success) {
    throw createError({
      statusCode: 400,
      message: result.error.issues[0].message
    })
  }

  // Zod 4 applies defaults even inside partial(); only apply fields explicitly sent.
  const data = Object.fromEntries(Object.entries(result.data).filter(([key]) => Object.hasOwn(body, key))) as typeof result.data

  const { tags, notifications, notificationDelays, ...monitorData } = data
  const monitor = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM monitors WHERE id=${id} FOR UPDATE`
    const current=await tx.monitor.findFirstOrThrow({where:{id,workspaceId:session.workspaceId,environmentId:session.environmentId}})
    // 舊的 site-audit／security-scan 轉成合併類型（只改型別時，用目前的設定轉）
    if (monitorData.type === 'site-audit' || monitorData.type === 'security-scan') {
      const converted = toWebsiteSecurityAudit({ type: monitorData.type, body: Object.hasOwn(monitorData, 'body') ? monitorData.body : hydrateMonitor(current).body })
      monitorData.type = converted.type
      monitorData.body = converted.body
    }
    // url 是敏感欄位，DB 裡是 NULL；要從 seal/envelope 還原後才判斷是否為空。
    if (monitorData.type === 'visual-diff') {
      const url = Object.hasOwn(monitorData, 'url') ? monitorData.url : hydrateMonitor(current).url
      if (!url) throw createError({statusCode:400,message:'URL is required for visual-diff monitors'})
    }
    if ((monitorData.type ?? current.type) === 'websocket' && ['type', 'url', 'body'].some(key => Object.hasOwn(monitorData, key))) {
      const stored = hydrateMonitor(current)
      assertWebSocketInput(Object.hasOwn(monitorData, 'url') ? monitorData.url : stored.url, Object.hasOwn(monitorData, 'body') ? monitorData.body : stored.body)
    }
    if ((monitorData.type ?? current.type) === 'grpc' && ['type', 'hostname', 'port', 'grpcServiceName'].some(key => Object.hasOwn(monitorData, key))) {
      const merged = { hostname: monitorData.hostname ?? current.hostname, port: monitorData.port ?? current.port, grpcServiceName: Object.hasOwn(monitorData, 'grpcServiceName') ? monitorData.grpcServiceName : current.grpcServiceName }
      if (!grpcHealthTarget(merged)) throw createError({ statusCode: 400, message: 'gRPC monitors need a hostname, a port and a service name without spaces (up to 200 characters)' })
    }
    if (monitorData.proxyId) { await assertWorkspaceIds(tx, 'proxy', [monitorData.proxyId], session.workspaceId); throw createError({statusCode:400,message:'HTTP proxy transport is not supported'}) }
    if (monitorData.dockerHost && /^\d+$/.test(monitorData.dockerHost)) await assertWorkspaceIds(tx, 'dockerHost', [Number(monitorData.dockerHost)], session.workspaceId)
    if (monitorData.remoteBrowserId) await assertWorkspaceIds(tx, 'remoteBrowser', [monitorData.remoteBrowserId], session.workspaceId)
    if (monitorData.parent) await assertWorkspaceIds(tx, 'monitor', [monitorData.parent], session.workspaceId)
    // P3-D8：型別或設定有變就重新檢查（設定可能只改其中一個）
    if ((monitorData.type ?? current.type) === 'composite' && (Object.hasOwn(monitorData, 'type') || Object.hasOwn(monitorData, 'body'))) {
      const body = Object.hasOwn(monitorData, 'body') ? monitorData.body : hydrateMonitor(current).body
      await assertCompositeConfig(tx, body, session.workspaceId, id)
    }
    // bruno-suite：型別、設定或間隔有變就重新檢查並同步掛載；型別改掉就全部解除掛載（collection 回到未掛載，不刪）
    const brunoScope = { workspaceId: session.workspaceId, environmentId: session.environmentId }
    if ((monitorData.type ?? current.type) === BRUNO_SUITE_TYPE) {
      if (['type', 'interval'].some(key => Object.hasOwn(monitorData, key))) assertBrunoSuiteInterval(monitorData.interval ?? current.interval)
      if (['type', 'body'].some(key => Object.hasOwn(monitorData, key))) {
        const config = await assertBrunoSuiteConfig(tx, Object.hasOwn(monitorData, 'body') ? monitorData.body : hydrateMonitor(current).body, brunoScope, id)
        monitorData.body = buildBrunoSuiteBody(config)
        await syncBrunoSuiteLinks(tx, id, config.suiteIds, brunoScope)
      }
    } else if (current.type === BRUNO_SUITE_TYPE) await syncBrunoSuiteLinks(tx, id, [], brunoScope)
    if (tags) {
      const ids = await assertWorkspaceIds(tx, 'tag', tags, session.workspaceId)
      await tx.monitorTag.deleteMany({ where: { monitorId: id } })
      if (ids.length) await tx.monitorTag.createMany({ data: ids.map(tagId => ({ monitorId: id, tagId })) })
    }
    if (notifications) {
      const ids = await assertWorkspaceIds(tx, 'notification', notifications, session.workspaceId)
      await tx.monitorNotification.deleteMany({ where: { monitorId: id } })
      if (ids.length) await tx.monitorNotification.createMany({ data: ids.map(notificationId => ({ monitorId: id, notificationId, delayMinutes: Number(notificationDelays?.[String(notificationId)]) || 0 })) })
    }
    // Read again inside the transaction so concurrent partial edits preserve current values.
    const updated:any=await fenceMonitorData(tx,current,monitorSecretUpdate(current,monitorData))
    for(const key of ['assertions','acceptedStatuscodes','tlsExpiryDays']) if(updated[key]===null)updated[key]=Prisma.DbNull
    return tx.monitor.update({ where:{id},data:updated,include:{tags:{include:{tag:true}},monitorNotifications:true} })
  })

  // Restart the monitor job with new settings
  if (monitor.active) {
    startMonitorJob(monitor)
  } else {
    stopMonitorJob(monitor.id)
  }

  return {
    ok: true,
    data: monitorEditorDTO(monitor)
  }
})
