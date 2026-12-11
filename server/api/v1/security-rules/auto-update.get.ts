// 讀取漏洞資料庫自動更新設定與上次執行狀態。
// viewer 可讀（requireWorkspace 預設 minimum 就是 viewer）：本端點回應完全不含任何機密，
// 金鑰只用 boolean 旗標表示「是否已設定」，findMany 取出的 value 永不進回應。
import { prisma } from '~/server/utils/prisma'
import { requireWorkspace } from '~/server/utils/workspace'
import { readAutoUpdateConfig, readAutoUpdateStatus } from '~/server/services/security-scan/auto-update'
import { AUTO_UPDATE_KEYS } from '~/server/services/security-scan/auto-update-config'

export default defineEventHandler(async event => {
  await requireWorkspace(event)
  const [config, status] = await Promise.all([
    readAutoUpdateConfig(),
    readAutoUpdateStatus(),
  ])
  const rows = await prisma.setting.findMany({
    where: { key: { in: ['securityFeedNvdKey', 'securityFeedGithubToken', AUTO_UPDATE_KEYS.sources] } },
    select: { key: true, value: true },
  })
  // 只判斷「有沒有值」；row.value 絕對不放進回應（來源設定只回 configured 布林）。
  const has = (key: string) => rows.some(row => row.key === key && !!row.value)
  return {
    ok: true,
    data: {
      config,
      // 是否存過來源設定：沒存過時 config.sources 是建議預設，前端可依個人／企業模式再調整預設勾選。
      configured: rows.some(row => row.key === AUTO_UPDATE_KEYS.sources),
      lastRunAt: status.lastRunAt,
      lastResult: status.lastResult,
      nvdApiKeyConfigured: has('securityFeedNvdKey'),
      githubTokenConfigured: has('securityFeedGithubToken'),
    },
  }
})
