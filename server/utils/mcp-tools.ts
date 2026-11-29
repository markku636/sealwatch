/** Read-only MCP tools. Every query is bound to the caller's resolved workspace/environment. */
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from './prisma'
import type { WorkspaceScope } from './workspace'
import { monitorFilter, monitorListDTO, monitorMetadataSelect, monitorListQuery, monitorStatusSql } from './monitor-query'
import type { McpTool } from './mcp-protocol'

const boundedText = z.string().trim().max(200)
const boundedLimit = (maximum: number, fallback: number) => z.number().int().min(1).max(maximum).default(fallback)

const searchMonitorsSchema = monitorListQuery.omit({ cursor: true, tagId: true, groupId: true }).extend({ limit: boundedLimit(100, 25) })
const statusPagesSchema = z.object({ query: boundedText.default(''), limit: boundedLimit(50, 25) })

export function buildMcpTools(scope: WorkspaceScope): McpTool[] {
  return [
    {
      name: 'search_monitors',
      description: '依名稱／類型／狀態搜尋目前 workspace+environment 的監控項，回傳安全摘要與目前狀態；不包含 URL、憑證或通知設定。',
      schema: searchMonitorsSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      run: async (args) => {
        const query = monitorListQuery.parse(args)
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
