// server/services/bruno/monitor-runs.ts — bruno-suite 監控最近幾次檢查的逐 collection 報告
// （計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md §3.4 P2；端點 GET /api/v1/monitors/:id/audit-reports?kind=bruno）。
// - 呼叫端先確認監控屬於目前的 workspace＋environment；這裡的查詢再綁一次 scope。
// - 以 monitor_run_id（＝那次心跳的 run_id）分組；暫停時「立即檢查」的試跑沒有 monitor_run_id，相鄰且 collection 不重複的併成一組。
// - worker 重試會讓同一次檢查的同一個 collection 有多筆 run：每個 collection 取最新一筆。
// - 只回 runReport() 的形狀（步驟狀態、HTTP、耗時、斷言摘要、擷取變數名稱），不回 response body、擷取值或任何 secrets。
// - 分頁：limit 1–20 次檢查；before＝上一頁回的 nextCursor（run id）。
import type { PrismaClient } from '@prisma/client'
import { runReport } from './test-report'
import { MAX_BRUNO_SUITE_COLLECTIONS } from '../../../shared/bruno-suite-monitor'

/** 試跑（沒有 monitor_run_id）併成一組的時間窗：一次檢查的預算上限是 300 秒 */
const TRIAL_WINDOW_MS = 300_000
const STATUS_RANK: Record<string, number> = { error: 0, fail: 1, running: 2, pass: 3 }

export interface MonitorBrunoRunsPage {
  ok: true
  data: Array<Record<string, unknown>>
  page: { limit: number; hasMore: boolean; nextCursor: string | null }
}

interface CheckGroup {
  key: string
  monitorRunId: string | null
  runs: any[]
}

export async function listMonitorBrunoRuns(
  prisma: PrismaClient,
  scope: { workspaceId: number; environmentId: number },
  id: number,
  { limit, before }: { limit: number; before?: string },
): Promise<MonitorBrunoRunsPage> {
  // 一次檢查最多 5 個 collection；留給重試的餘量 ×3，再多抓一組判斷有沒有下一頁
  const take = Math.min(400, (limit + 1) * MAX_BRUNO_SUITE_COLLECTIONS * 3)
  const rows = await prisma.brunoTestRun.findMany({
    where: {
      monitorId: id, trigger: 'monitor', workspaceId: scope.workspaceId,
      suite: { workspaceId: scope.workspaceId, environmentId: scope.environmentId },
      ...(before ? { id: { lt: BigInt(before) } } : {}),
    },
    orderBy: { id: 'desc' },
    take,
    select: {
      id: true, suiteId: true, status: true, startedAt: true, finishedAt: true, summary: true, monitorRunId: true,
      suite: { select: { name: true, position: true, monitorId: true } },
    },
  })

  // 依 run id 由新到舊分組
  const groups: CheckGroup[] = []
  for (const row of rows) {
    const current = groups.at(-1)
    if (row.monitorRunId) {
      if (current?.monitorRunId === row.monitorRunId) current.runs.push(row)
      else groups.push({ key: row.monitorRunId, monitorRunId: row.monitorRunId, runs: [row] })
      continue
    }
    const sameTrial = current && current.monitorRunId === null
      && !current.runs.some(run => run.suiteId === row.suiteId)
      && Math.abs(new Date(current.runs[0].startedAt).getTime() - new Date(row.startedAt).getTime()) <= TRIAL_WINDOW_MS
    if (sameTrial) current!.runs.push(row)
    else groups.push({ key: `trial-${row.id}`, monitorRunId: null, runs: [row] })
  }
  // 抓滿 take 時最後一組可能被截斷：丟掉，留給下一頁
  const complete = rows.length === take ? groups.slice(0, -1) : groups
  const page = complete.slice(0, limit)
  const hasMore = complete.length > limit || rows.length === take
  const last = page.at(-1)
  const nextCursor = hasMore && last ? String(last.runs.reduce((min, run) => run.id < min ? run.id : min, last.runs[0].id)) : null

  const runIds = page.flatMap(group => {
    const latest = new Map<number, any>()
    for (const run of group.runs) if (!latest.has(run.suiteId)) latest.set(run.suiteId, run)
    group.runs = [...latest.values()]
    return group.runs.map(run => run.id)
  })
  const steps = runIds.length ? await prisma.brunoTestStep.findMany({
    where: { runId: { in: runIds } },
    orderBy: [{ runId: 'asc' }, { stepIndex: 'asc' }],
    take: runIds.length * 50,
  }) : []
  const stepsByRun = new Map<string, any[]>()
  for (const step of steps) {
    const key = String(step.runId)
    if (!stepsByRun.has(key)) stepsByRun.set(key, [])
    stepsByRun.get(key)!.push(step)
  }

  const data = page.map((group): Record<string, unknown> => {
    const collections = group.runs
      // 執行順序：同一次檢查依 run id 由小到大（checker 依 position 依序建立）
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map(run => ({
        suiteId: run.suiteId,
        name: run.suite.name,
        attached: run.suite.monitorId === id,
        report: runReport(run, stepsByRun.get(String(run.id)) || []),
      }))
    const worst = collections.reduce((acc, item) => (STATUS_RANK[item.report.status] ?? 0) < (STATUS_RANK[acc] ?? 0) ? item.report.status : acc, 'pass')
    const startedAt = collections[0]?.report.startedAt ?? null
    const finished = collections.map(item => item.report.finishedAt).filter(Boolean).map(value => new Date(value).getTime())
    return {
      key: group.key,
      monitorRunId: group.monitorRunId,
      trial: group.monitorRunId === null,
      status: worst,
      startedAt,
      finishedAt: finished.length ? new Date(Math.max(...finished)) : null,
      collections,
    }
  })
  return { ok: true, data, page: { limit, hasMore, nextCursor } }
}
