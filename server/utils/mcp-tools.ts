/** Read-only MCP tools. Every query is bound to the caller's resolved workspace/environment. */
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from './prisma'
import type { WorkspaceScope } from './workspace'
import { monitorFilter, monitorListDTO, monitorMetadataSelect, monitorListQuery, monitorStatusSql, scopedMonitorIds } from './monitor-query'
import { uptimeWindows } from '../services/uptime/rollup-reader'
import { heartbeatSummary } from './serialize'
import { calculateUptime, calculateUptimeByPeriod, getDailyUptimeHistory, periodHours } from '../services/uptime/calculator'
import { resourceDTO } from './resource-secrets'
import { deliveryErrorInfo } from '../../utils/notification-error'
import type { McpTool } from './mcp-protocol'
import { certificateOverview } from './certificate-overview'
import { latencyBaseline } from './latency-baseline'
import { buildInvestigationBundle } from '../services/monitor/investigation'
import { compositeChildren } from './composite-children'
import { schedulerQueue } from './scheduler-queue'
import { triageActive } from '../services/security-scan/finding-lifecycle'
import { parseCompareTrend } from '../../shared/compare-trend'
import { securityOverview } from './security-overview'

const boundedText = z.string().trim().max(200)
const boundedLimit = (maximum: number, fallback: number) => z.number().int().min(1).max(maximum).default(fallback)
const monitorId = z.number().int().positive()

const searchMonitorsSchema = z.object({
  query: boundedText.default(''),
  status: z.enum(['all', 'up', 'down', 'pending', 'unknown', 'maintenance', 'paused', 'stale']).default('all'),
  type: z.string().max(40).regex(/^[a-z-]*$/).default(''),
  limit: boundedLimit(100, 25),
})
const heartbeatSchema = z.object({
  id: monitorId,
  limit: boundedLimit(100, 50),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  before: z.iso.datetime().optional(),
  beforeId: z.string().regex(/^[1-9]\d{0,19}$/).optional(),
  importantOnly: z.boolean().default(false),
})
const uptimeSchema = z.object({
  id: monitorId,
  period: z.enum(['24h', '7d', '30d', '1y', 'all']).default('all'),
  history: z.boolean().default(false),
  historyDays: z.number().int().min(1).max(365).default(90),
})
const statusPagesSchema = z.object({ query: boundedText.default(''), limit: boundedLimit(50, 25) })
const incidentsSchema = z.object({
  query: boundedText.default(''),
  impact: z.enum(['none', 'degraded', 'partial', 'major', 'maintenance']).optional(),
  limit: boundedLimit(50, 25),
})
const maintenanceSchema = z.object({ query: boundedText.default(''), activeOnly: z.boolean().default(false), limit: boundedLimit(50, 25) })
const uptimeBatchSchema = z.object({
  ids: z.array(monitorId).min(1).max(50),
  period: z.enum(['24h', '7d', '30d', '1y']).default('24h'),
})
const deliverySchema = z.object({
  status: z.enum(['pending', 'processing', 'delivered', 'cancelled', 'dead']).optional(),
  eventType: z.string().regex(/^[a-z-]{1,32}$/).optional(),
  search: boundedText.optional(),
  workspaceId: z.number().int().positive().optional(),
  limit: boundedLimit(50, 25),
})

async function scopedMonitor(scope: WorkspaceScope, id: number) {
  const monitor = await prisma.monitor.findFirst({
    where: { id, workspaceId: scope.workspaceId, environmentId: scope.environmentId },
    select: { ...monitorMetadataSelect, id: true, name: true },
  })
  if (!monitor) throw createError({ statusCode: 404, message: 'Monitor not found' })
  return monitor
}

export function buildMcpTools(scope: WorkspaceScope, adminSession: boolean): McpTool[] {
  const requireAdmin = () => {
    if (!adminSession) throw createError({ statusCode: 403, message: 'Platform administrator session required' })
  }
  const tools: McpTool[] = [
    {
      name: 'search_monitors',
      description: '依名稱／類型／狀態搜尋目前 workspace+environment 的監控項，回傳安全摘要與目前狀態；不包含 URL、憑證或通知設定。',
      schema: searchMonitorsSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const query = monitorListQuery.parse({ limit: args.limit, search: args.query, status: args.status, type: args.type })
        const ids = await prisma.$queryRaw<{ id: number }[]>(Prisma.sql`SELECT m.id FROM monitors m LEFT JOIN monitor_states s ON s.monitor_id=m.id WHERE ${monitorFilter(scope, query)} ORDER BY m.id LIMIT ${query.limit + 1}`)
        const hasMore = ids.length > query.limit
        const selected = ids.slice(0, query.limit).map(row => row.id)
        const rows = selected.length ? await prisma.monitor.findMany({
          where: { id: { in: selected }, workspaceId: scope.workspaceId, environmentId: scope.environmentId },
          select: monitorMetadataSelect, orderBy: { id: 'asc' },
        }) : []
        return { ok: true, data: rows.map(monitorListDTO), count: rows.length, hasMore, scope: { workspaceId: scope.workspaceId, environmentId: scope.environmentId } }
      },
    },
    {
      name: 'monitor_overview',
      description: '回傳目前 workspace+environment 的監控項狀態總數（up/down/pending/maintenance/paused/stale）。',
      schema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async () => {
        const rows = await prisma.$queryRaw<{ status: string; count: number }[]>(Prisma.sql`SELECT ${monitorStatusSql} AS status,count(*)::int AS count FROM monitors m LEFT JOIN monitor_states s ON s.monitor_id=m.id WHERE m.workspace_id=${scope.workspaceId} AND m.environment_id=${scope.environmentId} GROUP BY 1`)
        const summary: Record<string, number> = { total: 0, up: 0, down: 0, pending: 0, unknown: 0, maintenance: 0, paused: 0, stale: 0 }
        for (const row of rows) { summary[row.status] = row.count; summary.total += row.count }
        summary.unknown = summary.pending
        return { ok: true, data: summary, scope: { workspaceId: scope.workspaceId, environmentId: scope.environmentId } }
      },
    },
    {
      name: 'get_monitor',
      description: '依 ID 讀取單一監控項的安全摘要與目前狀態；找不到或不屬於目前 scope 時回 isError。',
      schema: z.object({ id: monitorId }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const monitor = await scopedMonitor(scope, args.id)
        return { ok: true, data: monitorListDTO(monitor) }
      },
    },
    {
      name: 'monitor_heartbeats',
      description: '查單一監控項最近的心跳（含 ping／checkCode／重要事件），可用 from/to 限定時間；上限 100 筆。',
      schema: heartbeatSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        await scopedMonitor(scope, args.id)
        if (args.from && args.to && args.from >= args.to) throw createError({ statusCode: 400, message: 'from must be before to' })
        const conditions: any[] = [{ monitorId: args.id }]
        if (args.from || args.to) conditions.push({ time: { ...(args.from ? { gte: new Date(args.from) } : {}), ...(args.to ? { lt: new Date(args.to) } : {}) } })
        if (args.importantOnly) conditions.push({ important: true })
        if (args.before) conditions.push({ time: { lt: new Date(args.before) } })
        if (args.beforeId) conditions.push({ id: { lt: BigInt(args.beforeId) } })
        const rows = await prisma.heartbeat.findMany({ where: { AND: conditions }, orderBy: [{ time: 'desc' }, { id: 'desc' }], take: args.limit + 1 })
        const hasMore = rows.length > args.limit
        const selected = rows.slice(0, args.limit)
        return {
          ok: true, data: selected.map(heartbeatSummary), count: selected.length, hasMore,
          oldest: selected.at(-1)?.time.toISOString() ?? null,
          oldestId: selected.at(-1) ? String(selected.at(-1)!.id) : null,
        }
      },
    },
    {
      name: 'monitor_uptime',
      description: '查單一監控項的可用率（24h／7d／30d／1y／all），可附每日歷史；需先確認監控項屬於目前 scope。',
      schema: uptimeSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const monitor = await scopedMonitor(scope, args.id)
        const uptime = args.period === 'all'
          ? await calculateUptimeByPeriod(args.id)
          : await calculateUptime(args.id, new Date(Date.now() - periodHours[args.period as keyof typeof periodHours] * 3_600_000))
        return {
          ok: true,
          data: {
            monitorId: args.id, monitorName: monitor.name, period: args.period, uptime,
            ...(args.history ? { history: await getDailyUptimeHistory(args.id, args.historyDays) } : {}),
          },
        }
      },
    },
    {
      name: 'uptime_batch',
      description: '一次比較最多 50 個監控項的可用率（24h／7d／30d／1y），只回目前 scope 內的 ID；任一 ID 越界即為 isError。',
      schema: uptimeBatchSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const ids: number[] = [...new Set(args.ids as number[])]
        await scopedMonitorIds(scope, ids)
        const hours = { '24h': 24, '7d': 168, '30d': 720, '1y': 8760 }[args.period as '24h' | '7d' | '30d' | '1y']
        const end = new Date(), start = new Date(end.getTime() - hours * 3_600_000)
        const values = await uptimeWindows(ids, [{ key: args.period, start, end }])
        const data: Record<string, { uptime: number | null; downtimeMinutes: number; upCount: number; downCount: number; coverage: number; avgPing: number | null }> = {}
        for (const id of ids) {
          const result = values.get(`${id}:${args.period}`)
          data[String(id)] = {
            uptime: result?.uptime ?? null, downtimeMinutes: Math.round((result?.downtimeMs ?? 0) / 60_000),
            upCount: result?.upCount ?? 0, downCount: result?.downCount ?? 0,
            coverage: result?.coverage ?? 0, avgPing: result?.avgPing ?? null,
          }
        }
        return { ok: true, period: args.period, data }
      },
    },
    {
      name: 'list_incidents',
      description: '列出目前 workspace 的狀態頁事件（標題／影響／建立時間），可依關鍵字與 impact 篩選；內文截斷至 2000 字。',
      schema: incidentsSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const rows = await prisma.incident.findMany({
          where: {
            statusPage: { workspaceId: scope.workspaceId },
            ...(args.query ? { OR: [{ title: { contains: args.query, mode: 'insensitive' as const } }, { content: { contains: args.query, mode: 'insensitive' as const } }] } : {}),
            ...(args.impact ? { impact: args.impact } : {}),
          },
          select: {
            id: true, title: true, content: true, style: true, impact: true, pin: true, createdAt: true, updatedAt: true,
            statusPage: { select: { slug: true, title: true } },
          },
          orderBy: { createdAt: 'desc' }, take: args.limit,
        })
        return {
          ok: true,
          data: rows.map(row => ({ ...row, content: row.content.slice(0, 2000), createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt?.toISOString() ?? null })),
          count: rows.length,
        }
      },
    },
    {
      name: 'get_incident',
      description: '讀取單一事件的完整內文與最多 50 則進度更新；事件必須屬於目前 workspace。',
      schema: z.object({ id: monitorId }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const incident = await prisma.incident.findFirst({
          where: { id: args.id, statusPage: { workspaceId: scope.workspaceId } },
          select: {
            id: true, title: true, content: true, style: true, impact: true, pin: true, createdAt: true, updatedAt: true,
            statusPage: { select: { slug: true, title: true } },
            updates: { select: { id: true, status: true, message: true, createdAt: true }, orderBy: { createdAt: 'asc' }, take: 50 },
          },
        })
        if (!incident) throw createError({ statusCode: 404, message: 'Incident not found' })
        return {
          ok: true,
          data: { ...incident, createdAt: incident.createdAt.toISOString(), updatedAt: incident.updatedAt?.toISOString() ?? null,
            updates: incident.updates.map(update => ({ ...update, createdAt: update.createdAt.toISOString() })) },
        }
      },
    },
    {
      name: 'list_maintenance',
      description: '列出目前 workspace 的維護窗口（標題／策略／起訖／關聯監控與狀態頁），可只看生效中；上限 50 筆。',
      schema: maintenanceSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const rows = await prisma.maintenance.findMany({
          where: {
            workspaceId: scope.workspaceId,
            ...(args.activeOnly ? { active: true } : {}),
            ...(args.query ? { title: { contains: args.query, mode: 'insensitive' as const } } : {}),
          },
          select: {
            id: true, title: true, description: true, strategy: true, active: true, startDate: true, endDate: true,
            duration: true, timezone: true, createdAt: true,
            monitors: { select: { monitor: { select: { id: true, name: true } } } },
            statusPages: { select: { statusPage: { select: { slug: true, title: true } } } },
          },
          orderBy: { createdAt: 'desc' }, take: args.limit,
        })
        return {
          ok: true,
          data: rows.map(row => ({ ...row, createdAt: row.createdAt.toISOString(),
            startDate: row.startDate?.toISOString() ?? null, endDate: row.endDate?.toISOString() ?? null,
            monitors: row.monitors.map(link => link.monitor), statusPages: row.statusPages.map(link => link.statusPage) })),
          count: rows.length,
        }
      },
    },
    {
      name: 'list_notification_channels',
      description: '列出目前 workspace 的通知通道中繼資料（名稱／類型／啟用／是否已設定），不回傳 webhook URL 或權杖。',
      schema: z.object({ limit: boundedLimit(100, 50) }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const rows = await prisma.notification.findMany({ where: { workspaceId: scope.workspaceId }, orderBy: { id: 'asc' }, take: args.limit })
        return { ok: true, data: rows.map(row => resourceDTO('notification', row)), count: rows.length }
      },
    },
    {
      name: 'delivery_log',
      description: '查詢告警投遞紀錄（狀態／錯誤碼的人類可讀指引）；與 REST 相同，僅平台管理員的已登入 session 可用，API key 不可。',
      schema: deliverySchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        requireAdmin()
        const where = {
          ...(args.status ? { status: args.status } : {}),
          ...(args.eventType ? { eventType: args.eventType } : {}),
          ...(args.workspaceId ? { workspaceId: args.workspaceId } : {}),
          ...(args.search ? { OR: [
            { monitor: { name: { contains: args.search, mode: 'insensitive' as const } } },
            { notification: { name: { contains: args.search, mode: 'insensitive' as const } } },
            { errorCode: { contains: args.search, mode: 'insensitive' as const } },
          ] } : {}),
        }
        const rows = await prisma.notificationOutbox.findMany({
          where, orderBy: { id: 'desc' }, take: args.limit + 1,
          select: {
            id: true, workspaceId: true, eventType: true, status: true, attempts: true, errorCode: true,
            createdAt: true, completedAt: true, monitor: { select: { name: true } }, notification: { select: { name: true } },
          },
        })
        const hasMore = rows.length > args.limit
        const shown = rows.slice(0, args.limit)
        return {
          ok: true,
          data: shown.map(row => ({
            id: String(row.id), workspaceId: row.workspaceId, eventType: row.eventType, status: row.status,
            attempts: row.attempts, error: typeof row.errorCode === 'string' && /^[A-Z0-9_]{1,64}$/.test(row.errorCode) ? {
              code: row.errorCode, ...deliveryErrorInfo(row.errorCode),
            } : null,
            createdAt: row.createdAt.toISOString(), completedAt: row.completedAt?.toISOString() ?? null,
            monitor: row.monitor?.name ?? null, channel: row.notification?.name ?? null,
          })),
          count: shown.length, hasMore,
        }
      },
    },
    {
      name: 'delivery_health',
      description: '近 24 小時各通知通道的投遞健康摘要（delivered/failed、最後狀態）；僅平台管理員 session 可用。',
      schema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async () => {
        requireAdmin()
        const since = new Date(Date.now() - 86_400_000)
        const [channels, recent] = await Promise.all([
          prisma.notification.findMany({ select: { id: true, name: true, type: true, active: true }, orderBy: { id: 'asc' }, take: 200 }),
          prisma.notificationOutbox.findMany({ where: { createdAt: { gte: since } }, orderBy: { id: 'desc' }, take: 2000,
            select: { id: true, notificationId: true, status: true, errorCode: true, createdAt: true } }),
        ])
        const latest = new Map<number, { status: string; error: string | null; at: string }>()
        const counts = new Map<number, { delivered: number; failed: number }>()
        for (const row of recent) {
          const count = counts.get(row.notificationId) || { delivered: 0, failed: 0 }
          if (row.status === 'delivered') count.delivered++
          else if (row.status === 'dead' || row.status === 'cancelled') count.failed++
          counts.set(row.notificationId, count)
          if (!latest.has(row.notificationId)) latest.set(row.notificationId, {
            status: row.status, error: typeof row.errorCode === 'string' && /^[A-Z0-9_]{1,64}$/.test(row.errorCode) ? row.errorCode : null,
            at: row.createdAt.toISOString(),
          })
        }
        return { ok: true, data: channels.map(channel => ({
          id: channel.id, name: channel.name, type: channel.type, active: channel.active,
          last: latest.get(channel.id) ?? null, delivered24h: counts.get(channel.id)?.delivered ?? 0, failed24h: counts.get(channel.id)?.failed ?? 0,
        })) }
      },
    },
    {
      name: 'list_status_pages',
      description: '列出目前 workspace 的狀態頁中繼資料（slug、標題、是否發布、建立時間）。',
      schema: statusPagesSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const rows = await prisma.statusPage.findMany({
          where: { workspaceId: scope.workspaceId, ...(args.query ? { title: { contains: args.query, mode: 'insensitive' as const } } : {}) },
          select: { slug: true, title: true, published: true, createdAt: true },
          orderBy: { createdAt: 'desc' }, take: args.limit,
        })
        return { ok: true, data: rows.map(row => ({ ...row, createdAt: row.createdAt.toISOString() })), count: rows.length }
      },
    },
    {
      name: 'recent_events',
      description: '列出目前 scope 所有監控項的重要事件（狀態轉換），依時間倒序，上限 50 筆。',
      schema: z.object({
        query: boundedText.default(''),
        limit: boundedLimit(50, 25),
        before: z.iso.datetime().optional(),
        beforeId: z.string().regex(/^[1-9]\d{0,19}$/).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const conditions: Prisma.Sql[] = [Prisma.sql`m.workspace_id=${scope.workspaceId}`, Prisma.sql`m.environment_id=${scope.environmentId}`]
        if (args.query) conditions.push(Prisma.sql`strpos(lower(m.name),lower(${args.query}))>0`)
        if (args.before) conditions.push(Prisma.sql`h.time < ${new Date(args.before)}`)
        if (args.beforeId) conditions.push(Prisma.sql`h.id < ${BigInt(args.beforeId)}`)
        const rows = await prisma.$queryRaw<any[]>(Prisma.sql`SELECT h.*,m.name AS "monitorName" FROM monitors m CROSS JOIN LATERAL (SELECT id,monitor_id AS "monitorId",status,time,ping,important,duration,check_code AS "checkCode",assertion_results AS "assertionResults" FROM heartbeats WHERE monitor_id=m.id AND important=true ORDER BY time DESC,id DESC LIMIT 25) h WHERE ${Prisma.join(conditions, ' AND ')} ORDER BY h.time DESC,h.id DESC LIMIT ${args.limit}`)
        const oldest = rows.at(-1)
        return {
          ok: true, data: rows.map(row => ({ ...heartbeatSummary(row), monitorName: row.monitorName })), count: rows.length,
          oldest: oldest?.time.toISOString() ?? null, oldestId: oldest ? String(oldest.id) : null,
        }
      },
    },
    {
      name: 'get_status_page',
      description: '讀取單一狀態頁的公開設定、收錄的監控項與最近事件；必須屬於目前 workspace。',
      schema: z.object({ slug: z.string().trim().min(1).max(200) }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const page = await prisma.statusPage.findFirst({
          where: { slug: args.slug, workspaceId: scope.workspaceId },
          select: { id: true, slug: true, title: true, description: true, theme: true, published: true, createdAt: true },
        })
        if (!page) throw createError({ statusCode: 404, message: 'Status page not found' })
        const [groups, links, incidents] = await Promise.all([
          prisma.statusPageGroup.findMany({ where: { statusPageId: page.id }, select: { id: true, name: true, weight: true }, orderBy: { weight: 'asc' }, take: 100 }),
          prisma.statusPageMonitor.findMany({ where: { group: { statusPageId: page.id }, monitor: { workspaceId: scope.workspaceId, environmentId: scope.environmentId } },
            select: { groupId: true, monitor: { select: monitorMetadataSelect } }, orderBy: { id: 'asc' }, take: 200 }),
          prisma.incident.findMany({ where: { statusPageId: page.id }, select: { id: true, title: true, impact: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 10 }),
        ])
        return {
          ok: true,
          data: {
            ...page, createdAt: page.createdAt.toISOString(),
            groups,
            monitors: links.map(link => ({ ...monitorListDTO(link.monitor), groupId: link.groupId })),
            incidents: incidents.map(incident => ({ ...incident, createdAt: incident.createdAt.toISOString() })),
          },
        }
      },
    },
    {
      name: 'list_certificates',
      description: '列出 HTTPS 檢查看到的 TLS 憑證，最快到期的在前（剩餘天數以到期日即時計算）。問「哪些憑證快到期／已過期」時用；filter=soon 為 TLS 到期門檻設定的最大天數以內（預設 21 天，回應的 window.soonDays）、expired 為已過期；有安全掃描報告的監控附 tlsGrade。不含指紋等原始資料。',
      schema: z.object({ filter: z.enum(['all', 'soon', 'expired']).default('all'), limit: boundedLimit(100, 25) }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => certificateOverview(scope, args.filter, args.limit),
    },
    {
      name: 'get_latency_baseline',
      description: '某監控最近 1 小時的延遲中位數，對照過去 7 天相同 UTC 時段的平常值（robust z-score）。問「現在是不是比平常慢」時用；status 為 normal／elevated／insufficient。phases 是請求時間分段（dns／connect／tls／ttfb／download）最近 24 小時中位數對照前 6 天，changed 指出變慢最多的一段（例如 ttfb 變慢＝伺服器端）。',
      schema: z.object({ id: monitorId }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => latencyBaseline(scope, args.id),
    },
    {
      name: 'investigate_monitor',
      description: '某監控的調查證據包：最近心跳與檢查碼、TLS、健檢報告摘要、瀏覽器流程失敗證據、通知投遞，以及依規則推測的「可能原因」hints（信心 high／medium／low：DNS、TLS、拒絕連線、逾時、HTTP 狀態、內容不符、改設定後開始失敗、同時失敗的其他監控、時好時壞、哪一段請求變慢、憑證快到期）。問「為什麼掛了」「先查哪裡」時用；hints 是規則推測、不是確定結論。不含 secret。',
      schema: z.object({ id: monitorId }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const bundle = await buildInvestigationBundle(args.id, scope.workspaceId, scope.environmentId, prisma)
        if (!bundle) throw createError({ statusCode: 404, message: 'Monitor not found' })
        return { ok: true, data: bundle }
      },
    },
    {
      name: 'get_composite_children',
      description: '組合監控（composite）的規則與每個子監控目前狀態，以及依規則即時算出的結果。調查組合監控為何 DOWN 時用；非組合監控回錯誤。',
      schema: z.object({ id: monitorId }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => compositeChildren(scope, args.id),
    },
    {
      name: 'get_autoscaling_status',
      description: '（平台管理員）擴縮判斷用的全域快照：最近 2 分鐘有心跳的 api／worker 實例（併發上限、執行中、是否排空中）、排程佇列（到期未領取數、最久等待秒數、執行中）、總容量與使用率。問「要不要擴容」「為什麼檢查積壓」時用；只讀資料庫，不查 Kubernetes。',
      schema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async () => {
        requireAdmin()
        const [instances, queue] = await Promise.all([
          prisma.workerInstance.findMany({
            where: { lastSeen: { gte: new Date(Date.now() - 120_000) } },
            select: { instanceId: true, role: true, concurrency: true, inflight: true, draining: true, startedAt: true, lastSeen: true },
            orderBy: { startedAt: 'asc' }, take: 200,
          }),
          schedulerQueue(prisma),
        ])
        const workers = instances.filter(row => row.role !== 'api')
        const capacity = workers.filter(row => !row.draining).reduce((sum, row) => sum + row.concurrency, 0)
        const running = workers.reduce((sum, row) => sum + row.inflight, 0)
        return {
          ok: true,
          data: {
            instances: { api: instances.filter(row => row.role === 'api').length, worker: workers.length, draining: workers.filter(row => row.draining).length },
            capacity, running, utilization: capacity > 0 ? Math.round(running / capacity * 1000) / 10 : null,
            queue,
            workers: workers.map(row => ({ id: row.instanceId.slice(0, 8), role: row.role, concurrency: row.concurrency, inflight: row.inflight, draining: row.draining, lastSeen: row.lastSeen.toISOString() })),
          },
        }
      },
    },
    {
      name: 'list_security_findings',
      description: '排程安全掃描的發現生命週期：每筆發現首次／最後出現、出現次數、是否已解決或重新出現，以及人工分流（接受風險／誤報與到期）。問「有哪些高風險還沒修」「這個問題多久了」時用；state 預設 open（未處理），minSeverity 篩最低嚴重度。',
      schema: z.object({
        monitorId: monitorId.optional(),
        state: z.enum(['open', 'resolved', 'triaged', 'all']).default('open'),
        minSeverity: z.enum(['info', 'low', 'medium', 'high', 'critical']).default('info'),
        limit: boundedLimit(100, 25),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const rank: Record<string, number> = { info: 0, low: 1, medium: 2, high: 3, critical: 4 }
        const now = new Date()
        const rows = await prisma.securityFindingState.findMany({
          where: { workspaceId: scope.workspaceId, environmentId: scope.environmentId, ...(args.monitorId ? { monitorId: args.monitorId } : {}) },
          orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }], take: 2000,
          select: { id: true, monitorId: true, key: true, rule: true, category: true, severity: true, title: true, firstSeenAt: true, lastSeenAt: true, resolvedAt: true, occurrences: true, reopenedCount: true, triage: true, triageNote: true, triageExpiresAt: true },
        })
        const items = rows.map(row => {
          const triaged = triageActive(row, now)
          return { ...row, state: triaged ? 'triaged' : row.resolvedAt ? 'resolved' : 'open', daysOpen: Math.floor(((row.resolvedAt ?? now).getTime() - row.firstSeenAt.getTime()) / 86_400_000) }
        }).filter(item => (args.state === 'all' || item.state === args.state) && (rank[item.severity] ?? 0) >= rank[args.minSeverity]!)
          .sort((a, b) => (rank[b.severity] ?? 0) - (rank[a.severity] ?? 0) || b.daysOpen - a.daysOpen)
        return { ok: true, total: items.length, data: items.slice(0, args.limit) }
      },
    },
    {
      name: 'get_security_overview',
      description: '安全總覽（與 /security 頁同一份資料）：每個有開安全檢查的監控最新一次報告的等級、分數、風險、各嚴重度未處理發現數與是否低於門檻，加上整體彙總（各等級數、未處理高風險、近 7 天新增）。問「整體資安狀況如何」「哪些站分數最低」時用；要看單筆發現改用 list_security_findings。',
      schema: z.object({
        onlyAttention: z.boolean().default(false).describe('只回分數低於門檻、有未處理高風險或狀態為 down 的監控'),
        limit: boundedLimit(200, 50),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const overview = await securityOverview(scope)
        const rows = args.onlyAttention ? overview.monitors.filter(row => row.status === 'down' || row.openHigh > 0 || (row.score !== null && row.score < row.minScore)) : overview.monitors
        return { ok: true, totals: overview.totals, truncated: overview.truncated || rows.length > args.limit, total: rows.length, data: rows.slice(0, args.limit) }
      },
    },
    {
      name: 'get_compare_trend',
      description: '排程兩站比較（site-compare 監控）的競品基準趨勢：最近幾次兩站健檢分數、A 領先次數、最新差距與 B 超越 A 的時間點。問「我們跟競品比起來最近怎樣」「對手什麼時候超過我們」時用。',
      schema: z.object({ monitorId, limit: boundedLimit(200, 50) }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const monitor = await prisma.monitor.findFirst({ where: { id: args.monitorId, workspaceId: scope.workspaceId, environmentId: scope.environmentId }, select: { id: true, name: true, type: true } })
        if (!monitor) return { ok: false, error: 'Monitor not found' }
        if (monitor.type !== 'site-compare') return { ok: false, error: 'Not a site-compare monitor' }
        // 心跳原文不外流：只回解析出的分數
        const beats = await prisma.heartbeat.findMany({ where: { monitorId: monitor.id }, orderBy: [{ time: 'desc' }, { id: 'desc' }], take: args.limit, select: { time: true, msg: true } })
        const points = parseCompareTrend(beats.map(beat => ({ time: beat.time.toISOString(), msg: beat.msg })))
        const overtakes = points.filter((point, index) => index > 0 && point.b > point.a && points[index - 1]!.a >= points[index - 1]!.b).map(point => point.time)
        const last = points.at(-1)
        return { ok: true, monitor: { id: monitor.id, name: monitor.name }, runs: points.length, aLed: points.filter(point => point.a >= point.b).length,
          latest: last ? { time: last.time, a: last.a, b: last.b, gap: last.a - last.b } : null, overtakes, data: points }
      },
    },
    {
      name: 'search',
      description: '整合搜尋：同一關鍵字跨監控項、心跳事件、事件、維護、狀態頁、通知通道（管理員另可查投遞紀錄）；每類結果有上限。',
      schema: z.object({
        query: z.string().trim().min(1).max(200),
        kinds: z.array(z.enum(['monitors', 'events', 'incidents', 'maintenance', 'status_pages', 'notifications', 'delivery'])).min(1).max(7)
          .default(['monitors', 'incidents', 'maintenance', 'status_pages', 'notifications']),
        limitPerKind: boundedLimit(20, 5),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const source: Record<string, string> = {
          monitors: 'search_monitors', events: 'recent_events', incidents: 'list_incidents', maintenance: 'list_maintenance',
          status_pages: 'list_status_pages', notifications: 'list_notification_channels', delivery: 'delivery_log',
        }
        const result: Record<string, unknown> = {}
        for (const kind of args.kinds) {
          const tool = tools.find(entry => entry.name === source[kind])!
          const raw: any = await tool.run(kind === 'monitors' || kind === 'events' || kind === 'incidents' || kind === 'maintenance' || kind === 'status_pages'
            ? { query: args.query, limit: args.limitPerKind }
            : kind === 'delivery' ? { search: args.query, limit: args.limitPerKind } : { limit: args.limitPerKind })
          const rows = Array.isArray(raw.data) ? raw.data : []
          result[kind] = kind === 'notifications'
            ? rows.filter((row: any) => String(row.name ?? '').toLowerCase().includes(args.query.toLowerCase())).slice(0, args.limitPerKind)
            : rows.slice(0, args.limitPerKind)
        }
        return { ok: true, query: args.query, scope: { workspaceId: scope.workspaceId, environmentId: scope.environmentId }, results: result }
      },
    },
  ]
  return tools
}
