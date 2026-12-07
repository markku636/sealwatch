// L1：真瀏覽器量測的型別與 web.dev 門檻（伺服器與頁面共用；不可 import playwright）。
export interface LabMetrics {
  lcpMs: number | null
  fcpMs: number | null
  cls: number | null
  tbtMs: number | null
  longestTaskMs: number | null
  domContentLoadedMs: number | null
  loadMs: number | null
  requests: number
  transferBytes: number
  thirdPartyBytes: number
  blockedRequests: number
}
export type LabRating = 'good' | 'needs-improvement' | 'poor'

/** web.dev 的門檻（TBT 用 Lighthouse 桌面版的分界）。 */
export const LAB_THRESHOLDS = { lcpMs: [2500, 4000], cls: [0.1, 0.25], tbtMs: [200, 600], fcpMs: [1800, 3000] } as const
export function rateLab(metric: keyof typeof LAB_THRESHOLDS, value: number | null): LabRating | null {
  if (value == null) return null
  const [good, poor] = LAB_THRESHOLDS[metric]
  return value <= good ? 'good' : value <= poor ? 'needs-improvement' : 'poor'
}

