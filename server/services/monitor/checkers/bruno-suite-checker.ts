// server/services/monitor/checkers/bruno-suite-checker.ts
// `bruno-suite` 監控（計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md §4）：
// 依 position 依序跑掛在這個監控底下的 Bruno collection（bruno_test_suites.monitor_id），每個 collection 一筆
// bruno_test_runs（trigger='monitor'、monitor_run_id＝這次心跳的 run_id），彙總成一筆心跳。
// - collection 清單以資料表為準；body 只讀 onFailure（shared/bruno-suite-monitor.ts）。
// - 整次預算＝min(monitor.timeout, WORKER_RUN_TIMEOUT_MS − 10 秒)；每個 collection＝min(自己的 timeoutSec, 剩餘)。
// - 同一行程同時最多 BRUNO_SUITE_CONCURRENCY（預設 2）個 bruno-suite 檢查；排隊時間算在預算內。
// - 手動 run 正在跑（撞部分唯一索引）→ 等 2 秒重試最多 3 次；還是忙記 busy，整次只有 busy 時回 PENDING（不發通知）。
import type { CheckResult } from '../checker'
import { parseBrunoSuiteConfig, summarizeSuiteCheck, DEFAULT_BRUNO_SUITE_TIMEOUT, type SuiteCheckEntry } from '../../../../shared/bruno-suite-monitor'
import type { BrunoTestRunOutcome, ExecuteBrunoTestOptions, ExecuteBrunoTestResult } from '../../bruno/test-runner'

export interface BrunoSuiteRow { id: number; name: string; position?: number; definition?: unknown; [key: string]: any }

export interface BrunoSuiteDeps {
  loadSuites?: (monitor: any) => Promise<BrunoSuiteRow[]>
  runSuite?: (suite: BrunoSuiteRow, options: ExecuteBrunoTestOptions) => Promise<ExecuteBrunoTestResult>
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  /** 預設讀 runtime-config 的 WORKER_RUN_TIMEOUT_MS */
  runTimeoutMs?: number
  now?: () => number
}

const BUSY_RETRIES = 3
const BUSY_WAIT_MS = 2000
const RUN_MARGIN_MS = 10_000

function concurrencyLimit(): number {
  const value = Number(process.env.BRUNO_SUITE_CONCURRENCY ?? 2)
  return Number.isSafeInteger(value) && value >= 1 && value <= 8 ? value : 2
}

// 行程內的上限（worker 路徑不用 API 的 withTestRunCapacity）
let active = 0
const waiting: Array<() => void> = []
async function acquireSlot(signal?: AbortSignal): Promise<() => void> {
  if (signal?.aborted) throw new Error('ABORTED')
  if (active >= concurrencyLimit()) {
    await new Promise<void>((resolve, reject) => {
      const wake = () => { signal?.removeEventListener('abort', abort); resolve() }
      const abort = () => { const index = waiting.indexOf(wake); if (index >= 0) waiting.splice(index, 1); reject(new Error('ABORTED')) }
      waiting.push(wake)
      signal?.addEventListener('abort', abort, { once: true })
    })
  }
  active++
  let released = false
  return () => {
    if (released) return
    released = true
    active--
    waiting.shift()?.()
  }
}
export function brunoSuiteSlots(): { active: number; waiting: number; limit: number } {
  return { active, waiting: waiting.length, limit: concurrencyLimit() }
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve() }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done, { once: true })
    if (signal?.aborted) done()
  })
}

async function defaultLoadSuites(monitor: any): Promise<BrunoSuiteRow[]> {
  const { workerPrisma } = await import('../../../utils/worker-prisma')
  return workerPrisma.brunoTestSuite.findMany({
    where: { monitorId: monitor.id, workspaceId: monitor.workspaceId, environmentId: monitor.environmentId },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  })
}

async function defaultRunSuite(suite: BrunoSuiteRow, options: ExecuteBrunoTestOptions): Promise<ExecuteBrunoTestResult> {
  const [{ workerPrisma }, { executeBrunoTestSuite }] = await Promise.all([
    import('../../../utils/worker-prisma'), import('../../bruno/test-runner'),
  ])
  return executeBrunoTestSuite(workerPrisma, suite, options)
}

async function defaultRunTimeoutMs(): Promise<number> {
  try {
    const { runtimeOptions } = await import('../runtime-config')
    return runtimeOptions().runTimeoutMs
  } catch {
    return 120_000
  }
}

function stepCount(suite: BrunoSuiteRow): number {
  const definition: any = typeof suite.definition === 'string' ? (() => { try { return JSON.parse(suite.definition as string) } catch { return null } })() : suite.definition
  return Array.isArray(definition?.steps) ? definition.steps.length : 0
}

export async function checkBrunoSuite(monitor: any, startTime = Date.now(), signal?: AbortSignal, deps: BrunoSuiteDeps = {}): Promise<CheckResult> {
  const now = deps.now || Date.now
  const parsed = parseBrunoSuiteConfig(monitor.body, { allowEmpty: true })
  if (!parsed.ok) return { status: 0, ping: 0, msg: (parsed as { error: string }).error, code: 'CONFIG_ERROR' }
  const { onFailure } = parsed.config
  if (!monitor.id) return { status: 0, ping: 0, msg: 'Save the monitor before running its collections', code: 'CONFIG_ERROR' }
  const suites = await (deps.loadSuites || defaultLoadSuites)(monitor)
  if (!suites.length) return { status: 0, ping: now() - startTime, msg: 'No collections attached to this monitor', code: 'CONFIG_ERROR' }

  const runTimeoutMs = deps.runTimeoutMs ?? await defaultRunTimeoutMs()
  const monitorBudgetMs = Math.max(1, Number(monitor.timeout) || DEFAULT_BRUNO_SUITE_TIMEOUT) * 1000
  const budgetMs = Math.max(1000, Math.min(monitorBudgetMs, runTimeoutMs - RUN_MARGIN_MS))
  const deadline = startTime + budgetMs
  const runSuite = deps.runSuite || defaultRunSuite
  const sleep = deps.sleep || defaultSleep
  const entries: SuiteCheckEntry[] = []
  const pushRest = (from: number, status: 'timeout' | 'skipped') => {
    for (let rest = from; rest < suites.length; rest++) entries.push({ name: suites[rest]!.name, status, steps: stepCount(suites[rest]!) })
  }

  let release: (() => void) | undefined
  try {
    // 只有真的要打外部請求時才排隊；等待時間算在預算內
    const slotSignal = AbortSignal.any([AbortSignal.timeout(Math.max(1, deadline - now())), ...(signal ? [signal] : [])])
    try { release = await acquireSlot(slotSignal) } catch {
      pushRest(0, 'timeout')
      const summary = summarizeSuiteCheck(entries, now() - startTime, Math.round(budgetMs / 1000))
      return { status: summary.status, ping: now() - startTime, msg: summary.msg, code: summary.code }
    }

    for (let index = 0; index < suites.length; index++) {
      const suite = suites[index]!
      const remaining = deadline - now()
      if (signal?.aborted || remaining <= 0) { pushRest(index, 'timeout'); break }
      let result: ExecuteBrunoTestResult | undefined
      for (let attempt = 0; attempt <= BUSY_RETRIES; attempt++) {
        const left = deadline - now()
        if (signal?.aborted || left <= 0) break
        result = await runSuite(suite, {
          triggeredBy: Number(monitor.userId) || Number(suite.createdBy) || 0, trigger: 'monitor', monitorId: monitor.id,
          monitorRunId: monitor.runId || null, budgetMs: left, signal, cleanup: false,
        })
        if (!result.busy || attempt === BUSY_RETRIES) break
        await sleep(Math.min(BUSY_WAIT_MS, Math.max(0, deadline - now())), signal)
      }
      if (!result) { pushRest(index, 'timeout'); break }
      if (result.busy === true) { entries.push({ name: suite.name, status: 'busy', steps: stepCount(suite) }); continue }
      const outcome: BrunoTestRunOutcome = result
      const timedOut = outcome.status === 'error' && (outcome.summary?.error === 'ABORTED' || deadline - now() <= 0)
      const entry: SuiteCheckEntry = timedOut
        ? { name: suite.name, status: 'timeout', steps: Number(outcome.summary?.total) || stepCount(suite) }
        : { name: suite.name, status: outcome.status, steps: Number(outcome.summary?.total) || 0,
            ...(outcome.failedStep ? { failedStep: outcome.failedStep } : {}),
            ...(outcome.status === 'error' && !outcome.failedStep ? { errorCode: outcome.summary?.error || 'TIMEOUT' } : {}) }
      entries.push(entry)
      if (entry.status === 'timeout') { pushRest(index + 1, 'timeout'); break }
      if (entry.status !== 'pass' && onFailure === 'stop') { pushRest(index + 1, 'skipped'); break }
    }
  } finally {
    release?.()
  }
  const summary = summarizeSuiteCheck(entries, now() - startTime, Math.round(budgetMs / 1000))
  return { status: summary.status, ping: now() - startTime, msg: summary.msg, code: summary.code }
}
