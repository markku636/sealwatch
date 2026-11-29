// server/api/v1/security-rules/bulk.post.ts
// 批量啟用／停用規則。只動目前 workspace 的規則，固定上限避免一次寫入過多資料。

import { z } from 'zod'
import { prisma } from '~/server/utils/prisma'

const input = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(300),
  active: z.boolean(),
}).strict()

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const parsed = input.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, message: parsed.error.issues[0]?.message || 'Invalid bulk rule request' })
  }
  const result = await prisma.securityRule.updateMany({
    where: { id: { in: parsed.data.ids }, workspaceId: scope.workspaceId },
    data: { active: parsed.data.active },
  })
  return { ok: true, updated: result.count }
})
