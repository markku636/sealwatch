// server/api/v1/monitors/[id]/uptime.get.ts
import { z } from 'zod'
import { calculateUptimeByPeriod, calculateUptime,periodHours, getDailyUptimeHistory } from '../../../../services/uptime/calculator'
import { monitorSlo } from '../../../../services/uptime/slo'

const querySchema = z.object({
  period: z.enum(['24h', '7d', '30d', '1y', 'all']).optional().default('all'),
  history: z.enum(['true', 'false']).optional().default('false'),
  historyDays: z.coerce.number().min(1).max(365).optional().default(90),
  // D6：一併回傳 SLO 摘要（監控沒設 SLO 時 slo 是 null）
  slo: z.enum(['true', 'false']).optional().default('false'),
})

export default defineEventHandler(async (event) => {
  const session = await requireRequestSession(event)
  
  if (!session?.user?.id) {
    throw createError({
      statusCode: 401,
      message: 'Unauthorized'
    })
  }

  const monitorId = parseInt(getRouterParam(event, 'id') || '0')
  
  if (!monitorId) {
    throw createError({
      statusCode: 400,
      message: 'Invalid monitor ID'
    })
  }

  // Verify monitor belongs to user
  const monitor = await prisma.monitor.findFirst({
    where: { id: monitorId, workspaceId: session.workspaceId, environmentId: session.environmentId },
    select: { id: true, name: true, sloTarget: true, sloWindowDays: true }
  })

  if (!monitor) {
    throw createError({
      statusCode: 404,
      message: 'Monitor not found'
    })
  }

  const query = getQuery(event)
  const params = querySchema.safeParse(query)
  
  if (!params.success) {
    throw createError({
      statusCode: 400,
      message: params.error.issues[0].message
    })
  }

  const { period, history, historyDays, slo } = params.data

  // Get uptime by period
  const uptimeByPeriod = period==='all'?await calculateUptimeByPeriod(monitorId):null

  const result: any = {
    monitorId,
    monitorName: monitor.name
  }

  if (period === 'all') {
    result.uptime = uptimeByPeriod
  } else {
    result.uptime = await calculateUptime(monitorId,new Date(Date.now()-periodHours[period]*3600000))
  }

  if (slo === 'true') result.slo = await monitorSlo(monitor)

  // Include daily history if requested
  if (history === 'true') {
    result.history = await getDailyUptimeHistory(monitorId, historyDays)
  }

  return {
    ok: true,
    data: result
  }
})
