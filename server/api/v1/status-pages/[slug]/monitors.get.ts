import { groupHealth, problemCount, type GroupHealth } from '../../../../utils/group-health'
import { raiseStatusByIncidents } from '../../../../services/status-page/overall-status'
import { visibleStatusPage } from '../../../../utils/public-status'
import { getRequestSession } from '../../../../utils/request-session'
// server/api/v1/status-pages/[slug]/monitors.get.ts
import { prisma } from '~/server/utils/prisma'
import { hydrateMonitor } from '~/server/utils/monitor-secrets'

/**
 * Get monitors for a public status page with pagination support
 * This endpoint is public (no auth required)
 * 
 * Optimized for performance:
 * - Uses database-level pagination (skip/take) instead of loading all data
 * - Only loads necessary relations
 * - Separate count query for pagination metadata
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  const query = getQuery(event)
  
  if (!slug) {
    throw createError({
      statusCode: 400,
      message: 'Slug is required'
    })
  }

  // Parse query parameters (limit will be overridden by status page perPage setting)
  const groupFilter = query.group ? Number(query.group) : null
  const page = Math.max(1, Number(query.page) || 1)
  const queryLimit = query.limit ? Math.min(50, Math.max(1, Number(query.limit))) : null
  const noPagination = query.no_pagination === 'true' || query.no_pagination === '1'
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 200) : ''
  // P9-U8：訪客「只看異常」——啟用中且目前不是 UP（離線／維護中／等待，含還沒有狀態的）。
  // 與 groupHealth 的分類一致，群組分頁的數量才對得上列表。
  const problemsOnly = query.problems === '1' || query.problems === 'true'
  const monitorFilter = (workspaceId: number) => ({
    workspaceId,
    ...(search ? { name: { contains: search, mode: 'insensitive' as const } } : {}),
    ...(problemsOnly ? { active: true, OR: [{ states: { none: {} } }, { states: { some: { status: { not: 1 } } } }] } : {}),
  })

  const basicPage = await visibleStatusPage(event)
  // Overall status is computed from every monitor on the page, independent of
  // the current group/page/search so the banner cannot flicker while browsing.
  const linkedMonitors = await prisma.statusPageMonitor.findMany({
    where: { group: { statusPageId: basicPage.id } },
    select: { monitor: { select: { active: true, states: { select: { status: true }, take: 1 } } } },
    take: 4000,
  })
  const activeStatuses = linkedMonitors
    .filter(link => link.monitor.active)
    .map(link => link.monitor.states[0]?.status ?? 2)
  // 有監控但全部暫停：顯示「監控已暫停」，不是「等待第一次檢查」（後者會讓訪客以為馬上就有資料）
  let pageOverallStatus = linkedMonitors.length && !activeStatuses.length ? 'paused' : 'unknown'
  if (activeStatuses.length) {
    const down = activeStatuses.filter(status => status === 0).length
    const maintenance = activeStatuses.filter(status => status === 3).length
    if (down === activeStatuses.length) pageOverallStatus = 'major-outage'
    else if (down > 0) pageOverallStatus = 'partial-outage'
    else if (maintenance === activeStatuses.length) pageOverallStatus = 'maintenance'
    else if (activeStatuses.every(status => status === 1)) pageOverallStatus = 'operational'
  }

  const statusPage = { ...basicPage, incidents: await prisma.incident.findMany({ where: { statusPageId: basicPage.id, pin: true }, orderBy: { createdAt: 'desc' }, take: 20, include: { updates: { orderBy: { createdAt: 'desc' }, take: 50 } } }) }
  // Incident impact can raise the banner above what linked monitors report (Checkly-style).
  pageOverallStatus = raiseStatusByIncidents(pageOverallStatus, statusPage.incidents as any)
  // Editing is a session capability; API keys never unlock the public editor.
  const session = await getRequestSession(event)
  let editAllowed = false
  if (session.user && event.context.authMethod === 'session') {
    const member = await prisma.workspaceMember.findFirst({
      where: { workspaceId: statusPage.workspaceId, userId: session.user.id },
      select: { role: true },
    })
    editAllowed = session.user.platformAdmin || (!!member && ['editor', 'owner'].includes(member.role))
  }
  const limit = queryLimit || statusPage.perPage || 5
  if (noPagination) {
    const scope = await requireWorkspace(event, 'editor')
    if (scope.workspaceId !== statusPage.workspaceId) throw createError({ statusCode: 404, message: 'Status page not found' })
  }

  // Get all groups with monitor counts (lightweight query for tabs)
  const groupsWithCounts = await prisma.statusPageGroup.findMany({
    where: { statusPageId: statusPage.id },
    orderBy: [{ weight: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      name: true,
      weight: true,
      _count: {
        select: { monitors: true }
      }
    }
  })

  // Group-level status for tabs, computed from all linked monitors (bounded).
  const groupLinks = await prisma.statusPageMonitor.findMany({
    where: { groupId: { in: groupsWithCounts.map(g => g.id) } },
    select: { groupId: true, monitor: { select: { active: true, states: { select: { status: true }, take: 1 } } } },
    take: 4000,
  })
  // P9-U9：群組彙總狀態＋各狀態數量（群組標題顯示「2 down」）
  const groupHealthById = new Map<number, GroupHealth>()
  for (const group of groupsWithCounts) {
    const statuses = groupLinks.filter(link => link.groupId === group.id && link.monitor.active).map(link => link.monitor.states[0]?.status ?? null)
    groupHealthById.set(group.id, groupHealth(statuses))
  }

  // Build group tabs
  const groupTabs = groupsWithCounts.map(group => ({
    id: group.id,
    name: group.name,
    count: problemsOnly ? problemCount(groupHealthById.get(group.id)) : group._count.monitors,
    total: group._count.monitors,
    status: groupHealthById.get(group.id)?.status || 'unknown',
    down: groupHealthById.get(group.id)?.down ?? 0,
    maintenance: groupHealthById.get(group.id)?.maintenance ?? 0,
    up: groupHealthById.get(group.id)?.up ?? 0,
    pending: groupHealthById.get(group.id)?.pending ?? 0,
  }))

  // If no pagination, load all data (for edit mode)
  if (noPagination) {
    const allGroups = await prisma.statusPageGroup.findMany({
      where: { statusPageId: statusPage.id },
      take: 100,
      orderBy: [{ weight: 'asc' }, { id: 'asc' }],
      include: {
        monitors: {
          where: { monitor: { workspaceId: statusPage.workspaceId } },
          take: 4000,
          include: {
            monitor: {
              include: {
                tags: {
                  include: { tag: true }
                }
              }
            }
          }
        }
      }
    })

    const publicGroupList = allGroups.map(group => ({
      id: group.id,
      name: group.name,
      weight: group.weight,
      monitorList: group.monitors.map(spm => formatMonitor(spm, statusPage.showTags))
    }))

    return {
      ok: true,
      data: {
        config: { ...formatConfig(statusPage, editAllowed), overallStatus: pageOverallStatus },
        incident: statusPage.incidents[0] ? formatIncident(statusPage.incidents[0]) : null,
        incidents: statusPage.incidents.map(formatIncident),
        publicGroupList,
        groupTabs,
        pagination: null
      }
    }
  }

  // Determine target group for pagination
  const targetGroupId = groupFilter || groupsWithCounts[0]?.id

  if (!targetGroupId) {
    return {
      ok: true,
      data: {
        config: { ...formatConfig(statusPage, editAllowed), overallStatus: pageOverallStatus },
        incident: statusPage.incidents[0] ? formatIncident(statusPage.incidents[0]) : null,
        incidents: statusPage.incidents.map(formatIncident),
        publicGroupList: [],
        groupTabs,
        pagination: {
          total: 0,
          currentPage: page,
          totalPages: 0,
          perPage: limit,
          hasNextPage: false,
          hasPrevPage: false
        }
      }
    }
  }

  // Get target group info
  const targetGroup = groupsWithCounts.find(g => g.id === targetGroupId)
  if (!targetGroup) {
    return {
      ok: true,
      data: {
        config: { ...formatConfig(statusPage, editAllowed), overallStatus: pageOverallStatus },
        incident: statusPage.incidents[0] ? formatIncident(statusPage.incidents[0]) : null,
        incidents: statusPage.incidents.map(formatIncident),
        publicGroupList: [],
        groupTabs,
        pagination: {
          total: 0,
          currentPage: page,
          totalPages: 0,
          perPage: limit,
          hasNextPage: false,
          hasPrevPage: false
        }
      }
    }
  }

  // Database-level pagination - only fetch the monitors we need
  const offset = (page - 1) * limit
  const paginatedMonitors = await prisma.statusPageMonitor.findMany({
    where: { groupId: targetGroupId, monitor: monitorFilter(statusPage.workspaceId) },
    skip: offset,
    take: limit,
    include: {
      monitor: {
        include: {
          tags: {
            include: { tag: true }
          }
        }
      }
    }
  })

  const totalMonitors = search || problemsOnly
    ? await prisma.statusPageMonitor.count({ where: { groupId: targetGroupId, monitor: monitorFilter(statusPage.workspaceId) } })
    : targetGroup._count.monitors
  const totalPages = Math.ceil(totalMonitors / limit)

  const publicGroupList = [{
    id: targetGroup.id,
    name: targetGroup.name,
    weight: targetGroup.weight,
    monitorList: paginatedMonitors.map(spm => formatMonitor(spm, statusPage.showTags))
  }]

  return {
    ok: true,
    data: {
      config: { ...formatConfig(statusPage, editAllowed), overallStatus: pageOverallStatus },
      incident: statusPage.incidents[0] ? formatIncident(statusPage.incidents[0]) : null,
        incidents: statusPage.incidents.map(formatIncident),
      publicGroupList,
      groupTabs,
      pagination: {
        total: totalMonitors,
        currentPage: page,
        totalPages,
        perPage: limit,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1
      }
    }
  }
})

// Helper functions
function formatConfig(statusPage: any, canEdit = false) {
  return {
    slug: statusPage.slug,
    canEdit,
    title: statusPage.title,
    description: statusPage.description,
    icon: statusPage.icon || '/sealwatch-mascot.png',
    theme: statusPage.theme,
    published: statusPage.published,
    showTags: statusPage.showTags,
    showPoweredBy: statusPage.showPoweredBy,
    showCertificateExpiry: statusPage.showCertificateExpiry,
    perPage: statusPage.perPage || 5,
    autoRefreshInterval: statusPage.autoRefreshInterval || 300,
    customCSS: statusPage.customCss,
    footerText: statusPage.footerText,
    googleAnalyticsId: statusPage.googleAnalyticsId,
    noIndex: !!statusPage.noIndex,
  }
}

function formatIncident(incident: any) {
  return {
    id: incident.id,
    title: incident.title,
    content: incident.content,
    style: incident.style,
    impact: incident.impact,
    pin: incident.pin,
    createdDate: incident.createdAt?.toISOString(),
    lastUpdatedDate: incident.updatedAt?.toISOString(),
    updates: [...(incident.updates || [])].reverse().map((update: any) => ({
      id: update.id,
      status: update.status,
      message: update.message,
      createdDate: update.createdAt?.toISOString(),
    })),
  }
}

function formatMonitor(spm: any, showTags: boolean) {
  // Sealed monitors store the URL in requestSecrets; hydrate only the public URL projection.
  const monitor = hydrateMonitor(spm.monitor)
  return {
    id: monitor.id,
    name: monitor.name,
    sendUrl: spm.sendUrl,
    // Only expose the target URL when the status page owner opted in.
    ...(spm.sendUrl && ['http', 'keyword', 'json-query'].includes(monitor.type) && monitor.url
      ? { url: monitor.url }
      : {}),

    type: monitor.type,
    tags: showTags && monitor.tags ? monitor.tags.map((mt: any) => ({
      id: mt.tag.id,
      name: mt.tag.name,
      color: mt.tag.color
    })) : []
  }
}
