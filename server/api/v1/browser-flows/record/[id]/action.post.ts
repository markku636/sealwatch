import { z } from 'zod'
import { requireWorkspace } from '~/server/utils/workspace'
import { getSession, recordAction } from '~/server/services/browser-flow-recorder'

const input = z.object({
  type: z.enum(['click', 'fill', 'assert', 'goto']),
  x: z.number().min(0).max(3840).optional(),
  y: z.number().min(0).max(4320).optional(),
  value: z.string().max(4096).optional(),
  url: z.string().trim().url().max(8192).optional(),
}).strict()

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const id = getRouterParam(event, 'id') || ''
  const session = getSession(id, scope.user.id)
  if (!session) throw createError({ statusCode: 404, message: 'Recording session expired' })
  const parsed = input.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, message: 'Invalid recording action' })
  try {
    return { ok: true, data: await recordAction(session, parsed.data) }
  } catch (error: any) {
    const denied = String(error?.message || '').includes('DESTINATION_DENIED')
    throw createError({ statusCode: denied ? 400 : 400, message: String(error?.message || 'Action failed').slice(0, 200) })
  }
})
