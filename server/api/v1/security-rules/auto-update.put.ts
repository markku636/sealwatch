// 寫入漏洞資料庫自動更新設定：僅 editor 以上可改（viewer → 403，requireWorkspace 會丟）。
// 不回傳金鑰，也不寫 lastRunAt / lastResult（那兩個由 poll 自行維護）。
import { z } from 'zod'
import { FEED_SOURCES } from '~/server/services/security-scan/feeds'
import { readAutoUpdateConfig, writeAutoUpdateConfig } from '~/server/services/security-scan/auto-update'
import { requireWorkspace } from '~/server/utils/workspace'

const schema = z.object({
  enabled: z.boolean(),
  intervalHours: z.union([z.literal(6), z.literal(12), z.literal(24), z.literal(168)]),
  sources: z.array(z.enum(FEED_SOURCES)).min(1).max(FEED_SOURCES.length),
}).strict()

export default defineEventHandler(async event => {
  await requireWorkspace(event, 'editor')
  // readValidatedBody + schema.parse：非法 body（多餘欄位／非法 interval／空或未知 sources）
  // 由 h3 轉成 400，沿用既有 keys.put.ts / update.post.ts 的錯誤處理風格。
  const parsed = await readValidatedBody(event, schema.parse)
  await writeAutoUpdateConfig(parsed)
  return { ok: true, data: { config: await readAutoUpdateConfig() } }
})
