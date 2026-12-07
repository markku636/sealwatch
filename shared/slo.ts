// D6：SLO 與錯誤預算（參考 Datadog SLO、Google SRE Workbook 的多視窗燒速告警）。
// 純函式：輸入各時間窗的 up／down 毫秒數，輸出預算用量、燒速與狀態。伺服器（API、告警）與介面共用。

/** 可選的 SLO 視窗（天） */
export const SLO_WINDOW_DAYS = [7, 28, 30, 90] as const
export type SloWindowDays = (typeof SLO_WINDOW_DAYS)[number]

/**
 * 快速燒速：1 小時燒速 ≥ 14.4 倍「且」6 小時 ≥ 6 倍。
 * 14.4 倍＝以 30 天視窗計，1 小時就燒掉 2% 預算；只看 1 小時會被短暫抖動誤觸，所以同時要求 6 小時也偏高。
 */
export const FAST_BURN = { hour: 14.4, sixHours: 6 } as const

export interface SloSpan { uptimeMs: number; downtimeMs: number }
export type SloState = 'healthy' | 'fast-burn' | 'exhausted' | 'no-data'

export interface SloSummary {
  target: number
  windowDays: number
  /** 視窗內實測可用率（%，排除維護與無資料時段）；沒有資料是 null */
  attainment: number | null
  /** 整個視窗允許的停機時間 */
  budgetMs: number
  usedMs: number
  remainingMs: number
  /** 剩餘比例 0–1（可小於 0＝超支） */
  remainingRatio: number
  /** 燒速：實際錯誤率 ÷ 允許錯誤率；1＝剛好在視窗結束時用完 */
  burnRate1h: number | null
  burnRate6h: number | null
  state: SloState
}

export function isValidSloTarget(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 50 && value < 100
}

function burnRate(span: SloSpan | null | undefined, allowedErrorRatio: number): number | null {
  if (!span) return null
  const observed = span.uptimeMs + span.downtimeMs
  if (!observed || allowedErrorRatio <= 0) return null
  return Math.round((span.downtimeMs / observed) / allowedErrorRatio * 100) / 100
}

export function sloSummary(input: { target: number; windowDays: number; window: SloSpan; hour?: SloSpan | null; sixHours?: SloSpan | null }): SloSummary {
  const allowed = 1 - input.target / 100
  const budgetMs = Math.round(allowed * input.windowDays * 86_400_000)
  const usedMs = Math.max(0, Math.round(input.window.downtimeMs))
  const observed = input.window.uptimeMs + input.window.downtimeMs
  const attainment = observed ? Math.round(input.window.uptimeMs / observed * 100_000) / 1000 : null
  const burnRate1h = burnRate(input.hour, allowed)
  const burnRate6h = burnRate(input.sixHours, allowed)
  const remainingMs = budgetMs - usedMs
  const state: SloState = !observed ? 'no-data'
    : usedMs >= budgetMs ? 'exhausted'
      : (burnRate1h ?? 0) >= FAST_BURN.hour && (burnRate6h ?? 0) >= FAST_BURN.sixHours ? 'fast-burn'
        : 'healthy'
  return {
    target: input.target, windowDays: input.windowDays, attainment, budgetMs, usedMs, remainingMs,
    remainingRatio: budgetMs ? Math.round(remainingMs / budgetMs * 1000) / 1000 : 0,
    burnRate1h, burnRate6h, state,
  }
}

/** 毫秒 → 「1h 5m」「43m 12s」「8s」 */
export function formatBudget(ms: number): string {
  const negative = ms < 0
  let seconds = Math.round(Math.abs(ms) / 1000)
  const days = Math.floor(seconds / 86_400); seconds -= days * 86_400
  const hours = Math.floor(seconds / 3600); seconds -= hours * 3600
  const minutes = Math.floor(seconds / 60); seconds -= minutes * 60
  const parts = days ? [`${days}d`, `${hours}h`] : hours ? [`${hours}h`, `${minutes}m`] : minutes ? [`${minutes}m`, `${seconds}s`] : [`${seconds}s`]
  return (negative ? '-' : '') + parts.filter(part => !/^0[hms]$/.test(part) || parts.length === 1).join(' ')
}
