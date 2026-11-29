// 只回傳「是否已設定」，永不回傳金鑰內容。
import { prisma } from '~/server/utils/prisma'
import { requireWorkspace } from '~/server/utils/workspace'

export default defineEventHandler(async event => {
  await requireWorkspace(event, 'editor')
  const rows = await prisma.setting.findMany({
    where: { key: { in: ['securityFeedNvdKey', 'securityFeedGithubToken'] } },
    select: { key: true, value: true },
  })
  const has = (key: string) => rows.some(row => row.key === key && !!row.value)
  return {
    ok: true,
    data: {
      nvdApiKeyConfigured: has('securityFeedNvdKey'),
      githubTokenConfigured: has('securityFeedGithubToken'),
      note: 'Keys are encrypted at rest, write-only, and only used by the live database update.',
    },
  }
})
