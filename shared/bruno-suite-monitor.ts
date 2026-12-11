// shared/bruno-suite-monitor.ts — `bruno-suite` 監控（一個監控依序觸發多個 Bruno collection）的純函式與常數。
// 計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md §2／§4.5。表單、API 驗證、checker 共用；不碰 DB、不 import 伺服器模組。
//
// monitor.body：`{ "version": 1, "suiteIds": [12, 7], "onFailure": "continue" }`
// - 執行時以 bruno_test_suites.monitor_id／position 為準；body 的 suiteIds 只是表單來回用的鏡像（寫入時由 API 同步到資料表）。
// - body 只有 id，不含任何 secrets。

export const BRUNO_SUITE_TYPE = 'bruno-suite'
/** 一個監控最多掛幾個 collection（每個 collection 仍是 20 步上限） */
export const MAX_BRUNO_SUITE_COLLECTIONS = 5
/** 最小檢查間隔（秒）：每次檢查最多打幾十個請求，不能沿用一般型別的 10 秒下限 */
export const MIN_BRUNO_SUITE_INTERVAL = 300
export const DEFAULT_BRUNO_SUITE_INTERVAL = 900
/** 整次檢查預算（秒）的預設與上限：worker 預設 120 秒會中斷一次執行，留 10 秒收尾 */
export const DEFAULT_BRUNO_SUITE_TIMEOUT = 110
/** 心跳訊息上限（字元） */
export const BRUNO_SUITE_MSG_LIMIT = 240

export const BRUNO_SUITE_ON_FAILURE = ['continue', 'stop'] as const
export type BrunoSuiteOnFailure = (typeof BRUNO_SUITE_ON_FAILURE)[number]

export interface BrunoSuiteConfig {
  version: 1
  suiteIds: number[]
  onFailure: BrunoSuiteOnFailure
}

export type BrunoSuiteConfigResult = { ok: true; config: BrunoSuiteConfig } | { ok: false; error: string }

/**
 * 解析並驗證 body。`allowEmpty` 給「複製出來、還沒選 collection 的監控」與表單初值用；API 寫入時一律不允許空清單。
 */
export function parseBrunoSuiteConfig(raw: unknown, options: { allowEmpty?: boolean } = {}): BrunoSuiteConfigResult {
  let value: any = raw
  if (typeof raw === 'string') {
    try { value = raw.trim() ? JSON.parse(raw) : {} } catch { return { ok: false, error: 'Bruno suite config is not valid JSON' } }
  }
  if (value === null || value === undefined) value = {}
  if (typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'Bruno suite config must be an object' }
  if (value.version !== undefined && value.version !== 1) return { ok: false, error: 'Unsupported Bruno suite config version' }
  const rawIds = value.suiteIds === undefined ? [] : value.suiteIds
  if (!Array.isArray(rawIds)) return { ok: false, error: 'suiteIds must be an array' }
  const suiteIds = rawIds.map((id: unknown) => typeof id === 'string' && /^\d+$/.test(id) ? Number(id) : id)
  if (!suiteIds.every((id: unknown) => Number.isSafeInteger(id) && (id as number) > 0)) return { ok: false, error: 'Collection ids must be positive integers' }
  if (new Set(suiteIds).size !== suiteIds.length) return { ok: false, error: 'Each collection can be added only once' }
  if (!suiteIds.length && !options.allowEmpty) return { ok: false, error: 'Pick at least one collection' }
  if (suiteIds.length > MAX_BRUNO_SUITE_COLLECTIONS) return { ok: false, error: `At most ${MAX_BRUNO_SUITE_COLLECTIONS} collections per monitor` }
  const onFailure = value.onFailure ?? 'continue'
  if (!(BRUNO_SUITE_ON_FAILURE as readonly string[]).includes(onFailure)) return { ok: false, error: 'onFailure must be continue or stop' }
  return { ok: true, config: { version: 1, suiteIds: suiteIds as number[], onFailure: onFailure as BrunoSuiteOnFailure } }
}

export function buildBrunoSuiteBody(input: { suiteIds: number[]; onFailure?: BrunoSuiteOnFailure }): string {
  return JSON.stringify({ version: 1, suiteIds: [...input.suiteIds], onFailure: input.onFailure ?? 'continue' })
}

// ── 一次檢查的彙總（checker 用；心跳 msg 與通知 detail 都來自這裡） ─────────────────

/** 每個 collection 在這次檢查的結果 */
export interface SuiteCheckEntry {
  name: string
  /**
   * pass／fail／error：runner 跑完的結果；busy：同一個 collection 另有執行中（手動 run）；
   * timeout：整次預算用完沒跑或跑到一半被停；skipped：onFailure=stop 時前面已失敗
   */
  status: 'pass' | 'fail' | 'error' | 'busy' | 'timeout' | 'skipped'
  steps?: number
  failedStep?: { index: number; name: string; httpStatus?: number | null; errorCode?: string | null }
  /** runner 的錯誤碼（error 時） */
  errorCode?: string | null
}

export interface SuiteCheckSummary {
  status: 0 | 1 | 2
  code: 'SUITE_PASSED' | 'SUITE_FAILED' | 'SUITE_TIMEOUT' | 'SUITE_BUSY'
  msg: string
}

/** 訊息裡的網址只留 origin＋path（step／collection 名稱是使用者自己寫的，可能貼了帶 token 的網址） */
function stripUrlQueries(text: string): string {
  return text.replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/gi, '$1')
}

function clip(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, Math.max(0, limit - 1))}…` : text
}

function describeFailure(entry: SuiteCheckEntry): string {
  const name = clip(entry.name, 60)
  if (entry.status === 'timeout') return `${name}: budget exceeded`
  const step = entry.failedStep
  if (!step) return `${name}: ${entry.errorCode || (entry.status === 'error' ? 'error' : 'failed')}`
  const parts = [`${name}: step ${step.index + 1} "${clip(step.name, 60)}"`]
  if (step.httpStatus) parts.push(`HTTP ${step.httpStatus}`)
  if (step.errorCode) parts.push(`(${step.errorCode})`)
  return parts.join(' ')
}

/**
 * 彙總一次檢查：全部通過＝UP；任一 fail／error／timeout＝DOWN；只有 busy（沒有真的失敗）＝PENDING（不發通知）。
 * msg 只放名稱與計數，不放回應內容、擷取值；網址去掉 query；總長 ≤ 240。
 */
export function summarizeSuiteCheck(entries: SuiteCheckEntry[], durationMs: number, budgetSec?: number): SuiteCheckSummary {
  const total = entries.length
  const seconds = (Math.max(0, durationMs) / 1000).toFixed(1)
  const failed = entries.filter(entry => entry.status === 'fail' || entry.status === 'error')
  const timedOut = entries.filter(entry => entry.status === 'timeout')
  const busy = entries.filter(entry => entry.status === 'busy')
  const skipped = entries.filter(entry => entry.status === 'skipped')
  const notRun = timedOut.length + skipped.length
  const finish = (summary: SuiteCheckSummary): SuiteCheckSummary =>
    ({ ...summary, msg: clip(stripUrlQueries(summary.msg), BRUNO_SUITE_MSG_LIMIT) })

  if (!failed.length && !timedOut.length) {
    if (busy.length) {
      return finish({ status: 2, code: 'SUITE_BUSY',
        msg: `${busy.length}/${total} collection${total === 1 ? '' : 's'} already running · ${busy.slice(0, 2).map(entry => clip(entry.name, 60)).join(', ')} · checked again next interval` })
    }
    const steps = entries.reduce((sum, entry) => sum + (Number(entry.steps) || 0), 0)
    return finish({ status: 1, code: 'SUITE_PASSED', msg: `${total}/${total} collection${total === 1 ? '' : 's'} passed · ${steps} step${steps === 1 ? '' : 's'} · ${seconds} s` })
  }
  if (!failed.length && timedOut.length) {
    const limit = budgetSec ? `${budgetSec} s` : `${seconds} s`
    return finish({ status: 0, code: 'SUITE_TIMEOUT', msg: `Check budget exceeded after ${limit} · ${notRun} collection${notRun === 1 ? '' : 's'} not run` })
  }
  const shown = failed.slice(0, 2).map(describeFailure)
  const more = failed.length > 2 ? ` +${failed.length - 2} more` : ''
  const tail = notRun ? ` · ${notRun} not run` : ''
  return finish({ status: 0, code: 'SUITE_FAILED', msg: `${failed.length}/${total} collection${total === 1 ? '' : 's'} failed · ${shown.join('; ')}${more}${tail}` })
}
