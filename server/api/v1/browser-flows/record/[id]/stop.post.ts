import { requireWorkspace } from '~/server/utils/workspace'
import { getSession, closeSession } from '~/server/services/browser-flow-recorder'

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const id = getRouterParam(event, 'id') || ''
  const session = getSession(id, scope.user.id)
  if (!session) throw createError({ statusCode: 404, message: 'Recording session expired' })
  const steps = session.steps
  await closeSession(id)
  return { ok: true, data: { steps } }
})
