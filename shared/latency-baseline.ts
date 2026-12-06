/**
 * D9 異常偵測第一步（參考 Datadog anomaly monitor 的「同時段基準」概念，唯讀、不告警）：
 * 最近 1 小時的 UP 延遲中位數，對照過去 7 天同一（UTC）小時的中位數與 MAD（median absolute deviation）。
 * 用 robust z-score，避免少數極端值把平均與標準差拉偏。
 */
export const BASELINE_MIN_SAMPLES = 20
export const RECENT_MIN_SAMPLES = 3
/** 同時滿足：robust z ≥ 3 且 至少慢 1.5 倍——只看 z 會在非常穩定的服務上對幾 ms 的差異大驚小怪。 */
export const ELEVATED_Z = 3
export const ELEVATED_RATIO = 1.5

export interface LatencySample { median: number | null; samples: number }
export interface BaselineSample extends LatencySample { mad: number | null }
export type LatencyBaselineStatus = 'normal' | 'elevated' | 'insufficient'

export interface LatencyBaselineResult {
  baseline: BaselineSample
  recent: LatencySample
  ratio: number | null
  zScore: number | null
  status: LatencyBaselineStatus
}

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits

/** MAD 可能是 0（延遲完全一樣）；下限取 1 ms 或中位數的 5%，避免除以 0 或對 1 ms 的差異給出極大的 z。 */
export function scaledMad(median: number, mad: number): number {
  return 1.4826 * Math.max(mad, 1, median * 0.05)
}

export function evaluateLatencyBaseline(baseline: BaselineSample, recent: LatencySample): LatencyBaselineResult {
  const enough = baseline.samples >= BASELINE_MIN_SAMPLES && recent.samples >= RECENT_MIN_SAMPLES
    && baseline.median !== null && baseline.mad !== null && recent.median !== null
  if (!enough) return { baseline, recent, ratio: null, zScore: null, status: 'insufficient' }
  const base = baseline.median!, now = recent.median!
  const ratio = base > 0 ? round(now / base) : null
  const zScore = round((now - base) / scaledMad(base, baseline.mad!))
  const elevated = zScore >= ELEVATED_Z && (ratio === null || ratio >= ELEVATED_RATIO)
  return { baseline, recent, ratio, zScore, status: elevated ? 'elevated' : 'normal' }
}

/** 最近一小時跨越的 UTC 小時（通常 2 個），基準只取這些小時的資料。 */
export function baselineHours(now: Date): number[] {
  const hours = new Set([new Date(now.getTime() - 3_600_000).getUTCHours(), now.getUTCHours()])
  return [...hours].sort((a, b) => a - b)
}
