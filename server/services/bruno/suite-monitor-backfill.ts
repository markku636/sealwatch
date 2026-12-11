// server/services/bruno/suite-monitor-backfill.ts
// 計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md §2.5／§5.3（P3）：
// 舊的 Bruno 測試套件（不屬於任何監控的 bruno_test_suites）一次性轉成 bruno-suite 監控，之後套件不再有自己的排程器。
// 不是 SQL migration：監控列要經 reserveMonitorId／initialMonitorSchedule／monitorDbInput（加密欄位、lease 初值），所以在啟動時由應用程式做。
//
// - 有排程（schedule_interval_sec > 0）→ 啟用的監控，沿用原間隔（不足 300 秒時拉到 300）；手動 → 暫停的監控（「立即檢查」仍可跑）。
// - 監控擁有者＝套件建立者；建立者已不是 workspace 成員時改用該 workspace 的 owner；都找不到就略過那個套件（記 log）。
// - 掛上工作區的預設通知頻道（is_default 且啟用）——跟在表單新建監控時預設勾選的一致。
// - 回填後把套件的 schedule_interval_sec／next_run_at 設為 NULL（欄位本身 P4 才刪）。
// - 冪等：單一交易＋pg_try_advisory_xact_lock（多個 pod 同時啟動只有一個在做）；做完寫設定鍵 BACKFILL_KEY，
//   之後不再執行——使用者事後從監控移除的 collection 不會被再自動建監控。設定鍵記下建立的監控 id，供回滾參考。
// - 失敗：整批回滾（不寫設定鍵，下次啟動再試），只記 log，不擋啟動。
// - 回滾提醒：刪掉回填建立的監控之前，先把那些套件的 monitor_id 設回 NULL，否則外鍵 cascade 會連 collection 與報告一起刪。
import type { PrismaClient } from '@prisma/client'
import { createMonitorSchema } from '../../utils/monitor-input'
import { monitorDbInput, reserveMonitorId } from '../../utils/monitor-secrets'
import { databaseNow, initialMonitorSchedule } from '../../utils/monitor-mutation'
import {
  BRUNO_SUITE_TYPE, DEFAULT_BRUNO_SUITE_INTERVAL, DEFAULT_BRUNO_SUITE_TIMEOUT, MIN_BRUNO_SUITE_INTERVAL, buildBrunoSuiteBody,
} from '../../../shared/bruno-suite-monitor'

export const BACKFILL_KEY = 'bruno_suite_monitor_backfill'
const LOCK = [1420261212, 1] as const

export interface BackfillEntry { suiteId: number; monitorId: number; active: boolean; interval: number }
export interface BackfillResult {
  status: 'done' | 'already-done' | 'locked'
  converted: BackfillEntry[]
  skipped: Array<{ suiteId: number; reason: string }>
}

/** 套件 → 監控的對照（純函式，方便單元測試） */
export function backfillPlan(suite: { scheduleIntervalSec: number | null }): { active: boolean; interval: number } {
  const schedule = Number(suite.scheduleIntervalSec) || 0
  if (schedule > 0) return { active: true, interval: Math.min(86400, Math.max(MIN_BRUNO_SUITE_INTERVAL, schedule)) }
  return { active: false, interval: DEFAULT_BRUNO_SUITE_INTERVAL }
}

export async function backfillBrunoSuiteMonitors(db: PrismaClient): Promise<BackfillResult> {
  return db.$transaction(async (tx: any): Promise<BackfillResult> => {
    const [lock] = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(${LOCK[0]}::int, ${LOCK[1]}::int) AS acquired`
    if (!lock?.acquired) return { status: 'locked', converted: [], skipped: [] }
    if (await tx.setting.findUnique({ where: { key: BACKFILL_KEY } })) return { status: 'already-done', converted: [], skipped: [] }

    const suites = await tx.brunoTestSuite.findMany({
      where: { monitorId: null },
      orderBy: { id: 'asc' },
      select: { id: true, name: true, workspaceId: true, environmentId: true, createdBy: true, scheduleIntervalSec: true },
    })
    const converted: BackfillEntry[] = []
    const skipped: Array<{ suiteId: number; reason: string }> = []
    const defaultChannels = new Map<number, number[]>()
    const now = await databaseNow(tx)

    for (const suite of suites) {
      const member = await tx.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: suite.workspaceId, userId: suite.createdBy } }, select: { userId: true } })
      const owner = member ?? await tx.workspaceMember.findFirst({ where: { workspaceId: suite.workspaceId, role: 'owner' }, orderBy: { userId: 'asc' }, select: { userId: true } })
      if (!owner) { skipped.push({ suiteId: suite.id, reason: 'NO_WORKSPACE_OWNER' }); continue }

      const plan = backfillPlan(suite)
      const parsed = createMonitorSchema.parse({
        name: suite.name, type: BRUNO_SUITE_TYPE, interval: plan.interval, timeout: DEFAULT_BRUNO_SUITE_TIMEOUT, maxretries: 0,
        active: plan.active, body: buildBrunoSuiteBody({ suiteIds: [suite.id] }),
      })
      const { tags: _tags, notifications: _notifications, notificationDelays: _delays, clearSecrets: _clear, ...monitorData } = parsed as any
      const id = await reserveMonitorId(tx)
      const input: any = { ...monitorData, ...initialMonitorSchedule(id, plan.interval, now), id,
        workspaceId: suite.workspaceId, environmentId: suite.environmentId, userId: owner.userId }
      for (const key of ['assertions', 'acceptedStatuscodes', 'tlsExpiryDays']) if (input[key] === null) delete input[key]
      await tx.monitor.create({ data: monitorDbInput(input) })
      await tx.brunoTestSuite.update({ where: { id: suite.id }, data: { monitorId: id, position: 0, scheduleIntervalSec: null, nextRunAt: null } })

      if (!defaultChannels.has(suite.workspaceId)) {
        const rows = await tx.notification.findMany({ where: { workspaceId: suite.workspaceId, isDefault: true, active: true }, select: { id: true } })
        defaultChannels.set(suite.workspaceId, rows.map((row: { id: number }) => row.id))
      }
      const channels = defaultChannels.get(suite.workspaceId)!
      if (channels.length) await tx.monitorNotification.createMany({ data: channels.map(notificationId => ({ monitorId: id, notificationId, delayMinutes: 0 })) })
      converted.push({ suiteId: suite.id, monitorId: id, active: plan.active, interval: plan.interval })
    }

    await tx.setting.create({ data: { key: BACKFILL_KEY, type: 'json', value: JSON.stringify({ at: now.toISOString(), converted, skipped }) } })
    return { status: 'done', converted, skipped }
  }, { timeout: 120_000, maxWait: 10_000 })
}

/** 啟動時呼叫：任何錯誤都吞掉並記 log（交易已整批回滾，下次啟動再試），不影響啟動。 */
export async function runBrunoSuiteBackfill(db: PrismaClient, log: Pick<Console, 'info' | 'error'> = console): Promise<BackfillResult | null> {
  try {
    const result = await backfillBrunoSuiteMonitors(db)
    if (result.status === 'done' && (result.converted.length || result.skipped.length)) {
      log.info(`[Runtime] Converted ${result.converted.length} Bruno test suite(s) to bruno-suite monitors: ${result.converted.map(entry => `suite ${entry.suiteId} → monitor ${entry.monitorId}${entry.active ? '' : ' (paused)'}`).join(', ')}${result.skipped.length ? `; skipped ${result.skipped.map(entry => `suite ${entry.suiteId} (${entry.reason})`).join(', ')}` : ''}`)
    }
    return result
  } catch (error) {
    log.error('[Runtime] Bruno suite → monitor backfill failed; rolled back, will retry on next start', error)
    return null
  }
}
