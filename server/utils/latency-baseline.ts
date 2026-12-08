// D9：延遲對比平常（REST 與 MCP 共用）。聚合在 SQL 完成（percentile_cont），不把心跳搬進 Node；基準最多取 20,000 筆。
import { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import { baselineHours, evaluateLatencyBaseline } from '../../shared/latency-baseline'
import { emptyPhaseMedians, REQUEST_PHASES, summarizeRequestPhases, type PhaseMedians } from '../../shared/request-phases'

const num = (value: unknown): number | null => value === null || value === undefined ? null : Number(value)

export async function latencyBaseline(scope: { workspaceId: number; environmentId: number }, id: number) {
  const monitor = await prisma.monitor.findFirst({ where: { id, workspaceId: scope.workspaceId, environmentId: scope.environmentId }, select: { id: true } })
  if (!monitor) throw createError({ statusCode: 404, message: 'Monitor not found' })
  const [baseline, phases] = await Promise.all([computeLatencyBaseline(id), computeRequestPhases(id)])
  return { ok: true, data: { ...baseline, phases } }
}

/**
 * 請求時間分段：最近 24 小時 vs 前 6 天的各段中位數（只看 UP、有 timing 的心跳；最多 20,000 筆）。
 * percentile_cont 會略過 NULL（重用連線時的 connect／tls），所以各段樣本數可能不同；samples 是心跳數。
 */
export async function computeRequestPhases(id: number, db: any = prisma, now = new Date(), recentMs = 86_400_000) {
  // 「最近」預設 24 小時（詳情頁）；延遲異常告警用最近 1 小時，與告警的判斷窗一致
  const dayAgo = new Date(now.getTime() - recentMs), weekAgo = new Date(now.getTime() - 7 * 86_400_000)
  const rows: Array<Record<string, unknown>> = await db.$queryRaw(Prisma.sql`
    WITH t AS (
      SELECT time >= ${dayAgo} AS recent, timing FROM heartbeats
      WHERE monitor_id = ${id} AND status = 1 AND timing IS NOT NULL AND time >= ${weekAgo} AND time <= ${now}
      ORDER BY time DESC LIMIT 20000
    )
    SELECT recent, count(*)::int AS samples,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY (timing->>'dns')::float8) AS dns,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY (timing->>'connect')::float8) AS connect,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY (timing->>'tls')::float8) AS tls,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY (timing->>'ttfb')::float8) AS ttfb,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY (timing->>'download')::float8) AS download
    FROM t GROUP BY recent`)
  const pick = (recent: boolean): PhaseMedians => {
    const row = rows.find(item => Boolean(item.recent) === recent)
    if (!row) return emptyPhaseMedians()
    const medians = emptyPhaseMedians()
    medians.samples = Number(row.samples ?? 0)
    for (const phase of REQUEST_PHASES) medians[phase] = row[phase] === null || row[phase] === undefined ? null : Math.round(Number(row[phase]))
    return medians
  }
  return summarizeRequestPhases(pick(true), pick(false))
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
