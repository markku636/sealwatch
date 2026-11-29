/** Read-only MCP tools. Every query is bound to the caller's resolved workspace/environment. */
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from './prisma'
import type { WorkspaceScope } from './workspace'
import { monitorFilter, monitorListDTO, monitorMetadataSelect, monitorListQuery, monitorStatusSql } from './monitor-query'
import { heartbeatSummary } from './serialize'
import { calculateUptime, calculateUptimeByPeriod, getDailyUptimeHistory, periodHours } from '../services/uptime/calculator'
import type { McpTool } from './mcp-protocol'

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

async function scopedMonitor(scope: WorkspaceScope, id: number) {
  const monitor = await prisma.monitor.findFirst({
    where: { id, workspaceId: scope.workspaceId, environmentId: scope.environmentId },
    select: { ...monitorMetadataSelect, id: true, name: true },
  })
  if (!monitor) throw createError({ statusCode: 404, message: 'Monitor not found' })
  return monitor
}

export function buildMcpTools(scope: WorkspaceScope): McpTool[] {
  return [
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
        const rows = await prisma.heartbeat.findMany({ where: { AND: conditions }, orderBy: [{ time: 'desc' }, { id: 'desc' }], take: args.limit + 1 })
        const hasMore = rows.length > args.limit
        const selected = rows.slice(0, args.limit)
        return { ok: true, data: selected.map(heartbeatSummary), count: selected.length, hasMore, oldest: selected.at(-1)?.time.toISOString() ?? null }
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
  ]
}
