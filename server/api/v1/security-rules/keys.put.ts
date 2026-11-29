// 付費/限額 API 金鑰：加密存放、只寫不讀回。空字串代表清除。
import { z } from 'zod'
import { prisma } from '~/server/utils/prisma'
import { requireWorkspace } from '~/server/utils/workspace'
import { encryptSecret } from '~/server/utils/variables'
import { clearFeedCache } from '~/server/services/security-scan/feeds'

const schema = z.object({
  nvdApiKey: z.string().max(256).optional(),
  githubToken: z.string().max(512).optional(),
}).strict()

const context = (key: string) => `security-feed-${key}`

export default defineEventHandler(async event => {
  await requireWorkspace(event, 'editor')
  const body = await readValidatedBody(event, schema.parse)
  for (const [field, key] of [['nvdApiKey', 'securityFeedNvdKey'], ['githubToken', 'securityFeedGithubToken']] as const) {
    const value = body[field]
    if (value === undefined) continue
    const stored = value.trim() ? encryptSecret(value.trim(), context(key)) : null
    await prisma.setting.upsert({
      where: { key },
      update: { value: stored, type: 'string' },
      create: { key, value: stored, type: 'string' },
    })
  }
  clearFeedCache()
  const stored = await prisma.setting.findMany({
    where: { key: { in: ['securityFeedNvdKey', 'securityFeedGithubToken'] } },
    select: { key: true, value: true },
  })
  const has = (key: string) => stored.some(row => row.key === key && !!row.value)
  return { ok: true, data: { nvdApiKeyConfigured: has('securityFeedNvdKey'), githubTokenConfigured: has('securityFeedGithubToken') } }
})
