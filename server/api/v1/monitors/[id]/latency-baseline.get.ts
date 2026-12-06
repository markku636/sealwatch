// D9：延遲對比平常（唯讀）。核心在 server/utils/latency-baseline.ts。
import { requireWorkspace } from '../../../../utils/workspace'
import { latencyBaseline } from '../../../../utils/latency-baseline'

export default defineEventHandler(async (event) => {
  const scope = await requireWorkspace(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isSafeInteger(id) || id <= 0) throw createError({ statusCode: 400, message: 'Invalid monitor ID' })
  return latencyBaseline(scope, id)
})
