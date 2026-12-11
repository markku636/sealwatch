// bruno-suite 監控建立／更新時的設定檢查與掛載同步（計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md §2.3）。
// 仿 composite-input.ts：在呼叫端的 transaction 內做，鎖住被選的 collection 列，避免兩個監控同時掛同一個 collection。
import { Prisma } from '@prisma/client'
import { MIN_BRUNO_SUITE_INTERVAL, parseBrunoSuiteConfig, type BrunoSuiteConfig } from '../../shared/bruno-suite-monitor'

export interface BrunoSuiteScope { workspaceId: number; environmentId: number }

/** 驗證 body：1–5 個、不重複、同 workspace＋environment、沒有被其他監控掛著。回傳正規化後的設定。 */
export async function assertBrunoSuiteConfig(tx: any, body: unknown, scope: BrunoSuiteScope, monitorId?: number): Promise<BrunoSuiteConfig> {
  const parsed = parseBrunoSuiteConfig(body)
  if (!parsed.ok) throw createError({ statusCode: 400, message: (parsed as { error: string }).error })
  const { config } = parsed as { config: BrunoSuiteConfig }
  const rows: Array<{ id: number; monitor_id: number | null }> = await tx.$queryRaw`
    SELECT id, monitor_id FROM bruno_test_suites
    WHERE id IN (${Prisma.join(config.suiteIds)}) AND workspace_id = ${scope.workspaceId} AND environment_id = ${scope.environmentId}
    ORDER BY id FOR UPDATE`
  if (rows.length !== config.suiteIds.length) throw createError({ statusCode: 400, message: 'Bruno collection not found in this environment' })
  if (rows.some(row => row.monitor_id !== null && row.monitor_id !== monitorId)) {
    throw createError({ statusCode: 400, message: 'A Bruno collection can belong to only one monitor; remove it from the other monitor first' })
  }
  return config
}

export function assertBrunoSuiteInterval(interval: unknown): void {
  if (!(Number(interval) >= MIN_BRUNO_SUITE_INTERVAL)) {
    throw createError({ statusCode: 400, message: `Bruno suite monitors need a check interval of at least ${MIN_BRUNO_SUITE_INTERVAL} seconds` })
  }
}

/** 讓資料表與設定一致：清單內的依序掛上、被移除的回到未掛載（不刪資料）。suiteIds 必須先經 assertBrunoSuiteConfig。 */
export async function syncBrunoSuiteLinks(tx: any, monitorId: number, suiteIds: number[], scope: BrunoSuiteScope): Promise<void> {
  await tx.brunoTestSuite.updateMany({
    where: { monitorId, workspaceId: scope.workspaceId, environmentId: scope.environmentId, ...(suiteIds.length ? { id: { notIn: suiteIds } } : {}) },
    data: { monitorId: null, position: 0 },
  })
  for (const [position, id] of suiteIds.entries()) {
    await tx.brunoTestSuite.updateMany({ where: { id, workspaceId: scope.workspaceId, environmentId: scope.environmentId }, data: { monitorId, position } })
  }
}
