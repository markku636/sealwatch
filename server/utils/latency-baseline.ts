// D9：延遲對比平常（REST 與 MCP 共用）。聚合在 SQL 完成（percentile_cont），不把心跳搬進 Node；基準最多取 20,000 筆。
import { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import { baselineHours, evaluateLatencyBaseline } from '../../shared/latency-baseline'

const num = (value: unknown): number | null => value === null || value === undefined ? null : Number(value)

export async function latencyBaseline(scope: { workspaceId: number; environmentId: number }, id: number) {
  const monitor = await prisma.monitor.findFirst({ where: { id, workspaceId: scope.workspaceId, environmentId: scope.environmentId }, select: { id: true } })
  if (!monitor) throw createError({ statusCode: 404, message: 'Monitor not found' })
  return { ok: true, data: await computeLatencyBaseline(id) }
}

/** 不檢查權限的計算本體：API（已檢查）與 worker 的異常告警共用 */
export async function computeLatencyBaseline(id: number, db: any = prisma, now = new Date()) {
  const hourAgo = new Date(now.getTime() - 3_600_000), weekAgo = new Date(now.getTime() - 7 * 86_400_000)
  const hours = baselineHours(now)
  const [baseline]: Array<{ median: unknown; mad: unknown; samples: number }> = await db.$queryRaw(Prisma.sql`
    WITH base AS (
      SELECT ping FROM heartbeats
      WHERE monitor_id = ${id} AND status = 1 AND ping IS NOT NULL AND time >= ${weekAgo} AND time < ${hourAgo}
        AND extract(hour FROM time AT TIME ZONE 'UTC')::int IN (${Prisma.join(hours)})
      ORDER BY time DESC LIMIT 20000
    ), med AS (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY ping) AS m, count(*)::int AS n FROM base)
    SELECT med.m AS median, med.n AS samples,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY abs(base.ping - med.m)) FROM base) AS mad
    FROM med`)
  const [recent]: Array<{ median: unknown; samples: number }> = await db.$queryRaw(Prisma.sql`
    SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY ping) AS median, count(*)::int AS samples
    FROM (SELECT ping FROM heartbeats WHERE monitor_id = ${id} AND status = 1 AND ping IS NOT NULL AND time >= ${hourAgo} AND time <= ${now} ORDER BY time DESC LIMIT 5000) recent`)
  const result = evaluateLatencyBaseline(
    { median: num(baseline?.median), mad: num(baseline?.mad), samples: Number(baseline?.samples ?? 0) },
    { median: num(recent?.median), samples: Number(recent?.samples ?? 0) },
  )
  return { ...result, hoursUtc: hours, windowDays: 7 }
}
