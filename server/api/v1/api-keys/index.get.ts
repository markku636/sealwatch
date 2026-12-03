// server/api/v1/api-keys/index.get.ts
import { prisma } from '~/server/utils/prisma'

export default defineEventHandler(async (event) => {
  const session = await requireWorkspace(event, 'owner')

  const apiKeys = await prisma.apiKey.findMany({
    where: { workspaceId: session.workspaceId },
    select: {
      id: true,
      name: true,
      createdAt: true,
      expires: true,
      active: true,
      scope: true, environmentId: true
      // Don't return the actual key value
    },
    orderBy: {
      createdAt: 'desc'
    }
  })

  // 統一回傳 { data } 形狀，與其他 /api/v1 端點一致；前端 mcp.vue 已用
  // `response?.data || response` 同時相容新舊形狀。
  return { data: apiKeys }
})
