import { monitorEditorDTO } from '../../../utils/monitor-secrets'
import { heartbeatSummary, monitorSummary, withTraceUrl } from '../../../utils/serialize'
import { traceSettings } from '../../../utils/trace-settings'
// server/api/v1/monitors/[id].get.ts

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

  const monitor = await prisma.monitor.findFirst({
    where: { id, workspaceId: session.workspaceId, environmentId: session.environmentId },
    include: {
      heartbeats: {
        take: 50,
        orderBy: [{ time: 'desc' },{id:'desc'}]
      },
      tags: { include: { tag: true } },
      monitorNotifications: {
        include: { notification: true }
      },
      brunoSources: { select: { collectionId: true, path: true, sourceEnvironment: true, ignoredBlocks: true, updatedAt: true } }
    }
  })

  if (!monitor) {
    throw createError({
      statusCode: 404,
      message: 'Monitor not found'
    })
  }

  const { template } = await traceSettings()
  // Convert BigInt to string for JSON serialization
  const serializedMonitor = {
    ...monitor,
    heartbeats: monitor.heartbeats.map(beat => withTraceUrl(heartbeatSummary(beat), template))
  }

  const { brunoSources, ...withoutSources } = serializedMonitor
  const editableSession = session.role !== 'viewer' && event.context.authMethod !== 'api-key'
  const dto = session.role === 'viewer' ? monitorSummary(withoutSources) : monitorEditorDTO(withoutSources, {includeBody: editableSession})
  return {
    ok: true,
    // Group and Bruno origin are display metadata, not request configuration.
    data: { ...dto, groupId: monitor.groupId, bruno: brunoSources[0] ?? null }
  }
})
