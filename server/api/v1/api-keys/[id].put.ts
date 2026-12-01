import { prisma } from '~/server/utils/prisma'
import { z } from 'zod'


const updateApiKeySchema = z.object({
  active: z.boolean().optional(),
  name: z.string().min(1).optional(),
  scope: z.enum(['read', 'write']).optional()
}).partial()

export default defineEventHandler(async (event) => {
  const session = await requireWorkspace(event, 'owner')
  const id = parseInt(getRouterParam(event, 'id') || '')
  const body = await readBody(event)

  if (isNaN(id)) {
    throw createError({
      statusCode: 400,
      message: 'Invalid API key ID'
    })
  }

  // Verify ownership
  const existing = await prisma.apiKey.findFirst({
    where: { id, workspaceId: session.workspaceId }
  })

  if (!existing) {
    throw createError({
      statusCode: 404,
      message: 'API key not found'
    })
  }

  const data = updateApiKeySchema.parse(body)

  const apiKey = await prisma.apiKey.update({
    where: { id, workspaceId: session.workspaceId },
    data,
    select: {
      id: true,
      name: true,
      scope: true,
      active: true,
      expires: true,
      createdAt: true
    }
  })

  return apiKey
})
