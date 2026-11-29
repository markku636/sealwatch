import { z } from 'zod'
import { requireWorkspace } from '~/server/utils/workspace'
import { startRecording, recorderLimits } from '~/server/services/browser-flow-recorder'

const input = z.object({ url: z.string().trim().url().max(8192) }).strict()

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const parsed = input.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, message: 'A valid http(s) URL is required' })
  try {
    const result = await startRecording(scope.user.id, parsed.data.url)
    return { ok: true, data: { ...result, limits: recorderLimits() } }
  } catch (error: any) {
    const denied = String(error?.message || '').includes('DESTINATION_DENIED')
    throw createError({ statusCode: denied ? 400 : 502, message: denied ? 'That URL is not allowed' : String(error?.message || 'Could not start recording').slice(0, 200) })
  }
})
