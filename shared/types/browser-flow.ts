// shared/types/browser-flow.ts — 合成瀏覽器流程（Checkly Browser Check 風格的宣告式子集）

export type BrowserFlowAction =
  | 'goto'
  | 'click'
  | 'fill'
  | 'selectOption'
  | 'check'
  | 'uncheck'
  | 'waitFor'
  | 'assertVisible'
  | 'assertText'
  | 'assertValue'
  | 'assertChecked'
  | 'assertCount'
  | 'assertUrl'
  | 'assertTitle'
  | 'assertHidden'
  | 'press'
  | 'waitForTimeout'

export interface BrowserFlowStep {
  action: BrowserFlowAction
  selector?: string
  value?: string
  timeoutMs?: number
  /** D13：主要 selector 找不到元素時依序改試（最多 3 個）；用到時檢查仍算通過，但標「改用備援」 */
  fallbackSelectors?: string[]
}

export interface BrowserFlowConfig {
  startUrl?: string
  steps: BrowserFlowStep[]
  viewport: { width: number; height: number }
  waitTimeoutMs: number
  ignoreTls: boolean
}
