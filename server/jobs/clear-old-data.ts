// server/jobs/clear-old-data.ts
// Clears old heartbeat data from the database based on keepDataPeriodDays setting

import { prisma } from '../utils/prisma'

const DEFAULT_KEEP_PERIOD = 180

/**
 * Clears old data from the heartbeat table.
 * Reads the keepDataPeriodDays setting and deletes heartbeats older than that period.
 * @returns {Promise<void>}
 */
/**
 * 排程掃描／健檢／比較的報告也存在 visual_check_artifacts，但它們不是心跳的附屬資料：
 * 一個月跑一次的掃描若跟著 keepDataPeriodDays（例如 7 天）清，就一份報告都不剩。
 * 這些報告只受各 checker 自己的「每監控最多 20 份」上限管，保留天數不清它們。
 */
export const REPORT_VIEWPORT_LABELS = ['security-report', 'audit-report', 'compare-report'] as const

type ClearOldDataDb = Pick<typeof prisma, 'setting' | 'heartbeat' | 'visualCheckArtifact'>

export async function clearOldData(db: ClearOldDataDb = prisma): Promise<void> {
  console.log('[ClearOldData] Starting cleanup job...')

  try {
    // Get keepDataPeriodDays setting
    const setting = await db.setting.findUnique({
      where: { key: 'keepDataPeriodDays' }
    })

    let keepDays = DEFAULT_KEEP_PERIOD

    if (setting?.value) {
      const parsed = parseInt(setting.value, 10)
      if (!isNaN(parsed)) {
        keepDays = parsed
      } else {
        console.warn('[ClearOldData] Failed to parse keepDataPeriodDays, using default:', DEFAULT_KEEP_PERIOD)
      }
    } else {
      // Create default setting if not exists
      await db.setting.upsert({
        where: { key: 'keepDataPeriodDays' },
        create: { key: 'keepDataPeriodDays', value: String(DEFAULT_KEEP_PERIOD) },
        update: {}
      })
      console.log('[ClearOldData] Created default keepDataPeriodDays setting:', DEFAULT_KEEP_PERIOD)
    }

    // If keepDays is less than 1, data deletion is disabled
    if (keepDays < 1) {
      console.log('[ClearOldData] Data deletion disabled (keepDataPeriodDays < 1)')
      return
    }

    console.log(`[ClearOldData] Clearing data older than ${keepDays} days...`)

    // Calculate cutoff date
    const cutoffDate = new Date()
    cutoffDate.setDate(cutoffDate.getDate() - keepDays)

    // Delete old heartbeats
    const heartbeatResult = await db.heartbeat.deleteMany({
      where: {
        time: { lt: cutoffDate }
      }
    })

    console.log(`[ClearOldData] Deleted ${heartbeatResult.count} old heartbeats`)

    // Visual diff 的差異圖比心跳大很多，跟著同一個保留天數清掉；基準是必要狀態，保留。
    // 報告類（REPORT_VIEWPORT_LABELS）不在此清：見上方常數說明。
    const visualResult = await db.visualCheckArtifact.deleteMany({
      where: { checkedAt: { lt: cutoffDate }, viewportLabel: { notIn: [...REPORT_VIEWPORT_LABELS] } },
    })
    console.log(`[ClearOldData] Deleted ${visualResult.count} old visual check artifacts`)

    // Note: stat_daily table doesn't exist in NuxtJS version
    // If you need it, add the model to schema.prisma first

    console.log('[ClearOldData] Cleanup completed successfully')
  } catch (error) {
    console.error('[ClearOldData] Failed to clear old data:', error)
  }
}
