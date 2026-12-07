// L1：真瀏覽器量測的型別與 web.dev 門檻（伺服器與頁面共用；不可 import playwright）。
export interface LabMetrics {
  lcpMs: number | null
  fcpMs: number | null
  /** 首位元組時間（navigation responseStart；舊結果沒有）。 */
  ttfbMs?: number | null
  cls: number | null
  tbtMs: number | null
  longestTaskMs: number | null
  domContentLoadedMs: number | null
  loadMs: number | null
  requests: number
  transferBytes: number
  thirdPartyBytes: number
  blockedRequests: number
  /** Lighthouse 式效能分數（0–100；伺服器量完就算好，舊結果沒有）。 */
  score?: number | null
  /** C4：首屏縮圖（480px 寬 JPEG data URL；拍不到就沒有）。 */
  screenshot?: string
  /** C2：量測裝置（舊結果沒有＝桌機）。手機＝412px 視窗、4 倍 CPU 降速、Lighthouse 的 slow 4G。 */
  device?: LabDevice
  /** C2：跑了幾次（取 LCP 中位數那一次的完整數據；1 次時沒有這兩個欄位）。 */
  runs?: number
  /** 各次的 LCP（ms），讓使用者看到量測的變異。 */
  runLcpMs?: Array<number | null>
  /** C4：載入過程畫面（參考 WebPageTest／GTmetrix filmstrip）：畫面有變化的時間點與縮圖，最多 12 張。 */
  filmstrip?: FilmstripFrame[]
  /** C5：請求 waterfall（Resource Timing；網址只留 origin＋path，最多 60 筆）。 */
  waterfall?: WaterfallEntry[]
}
export interface WaterfallEntry { url: string; type: string; startMs: number; durationMs: number; bytes: number; thirdParty: boolean }
export interface FilmstripFrame { ms: number; image: string }
export const FILMSTRIP_STEP_MS = 500
/** 依固定間隔取「當時畫面」：每格是時間點 ≤ t 的最後一張；還沒畫面就是 null。 */
export function filmstripAt(frames: FilmstripFrame[], ms: number): FilmstripFrame | null {
  let found: FilmstripFrame | null = null
  for (const frame of frames) { if (frame.ms <= ms) found = frame; else break }
  return found
}
export type LabDevice = 'desktop' | 'mobile'
export interface LabOptions { device?: LabDevice; runs?: 1 | 3 }
export type LabRating = 'good' | 'needs-improvement' | 'poor'

/** web.dev 的門檻（TBT 用 Lighthouse 桌面版的分界；TTFB 用 web.dev 的 800／1800 ms）。 */
export const LAB_THRESHOLDS = { lcpMs: [2500, 4000], cls: [0.1, 0.25], tbtMs: [200, 600], fcpMs: [1800, 3000], ttfbMs: [800, 1800] } as const
export function rateLab(metric: keyof typeof LAB_THRESHOLDS, value: number | null): LabRating | null {
  if (value == null) return null
  const [good, poor] = LAB_THRESHOLDS[metric]
  return value <= good ? 'good' : value <= poor ? 'needs-improvement' : 'poor'
}


// Lighthouse 效能分數：各指標用 log-normal 曲線換成 0–1，再加權（桌機與手機的曲線不同，與 Lighthouse 10 一致）。
// 沒有 Speed Index，權重按比例重新分配（FCP 10、LCP 25、TBT 30、CLS 25 → 除以 90）。
const CURVES = {
  desktop: { fcpMs: { p10: 934, median: 1600 }, lcpMs: { p10: 1200, median: 2400 }, tbtMs: { p10: 150, median: 350 }, cls: { p10: 0.1, median: 0.25 } },
  mobile: { fcpMs: { p10: 1800, median: 3000 }, lcpMs: { p10: 2500, median: 4000 }, tbtMs: { p10: 200, median: 600 }, cls: { p10: 0.1, median: 0.25 } },
} as const
const WEIGHTS = { fcpMs: 10, lcpMs: 25, tbtMs: 30, cls: 25 } as const

function erfc(x: number): number {
  // Abramowitz–Stegun 7.1.26
  const z = Math.abs(x), t = 1 / (1 + 0.5 * z)
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))))
  return x >= 0 ? r : 2 - r
}
/** 單一指標的 Lighthouse 分數（0–1）：中位數得 0.5、p10 得 0.9。 */
export function metricScore(metric: keyof typeof WEIGHTS, value: number, device: LabDevice = 'desktop'): number {
  const { p10, median } = CURVES[device][metric]
  if (value <= 0) return 1
  const sigma = Math.log(median / p10) / 1.2815516  // Φ⁻¹(0.9)
  const standard = Math.log(value / median) / sigma
  return Math.max(0, Math.min(1, erfc(standard / Math.SQRT2) / 2))
}
/** 0–100；缺任何一個指標就回 null。 */
export function labScore(lab: Pick<LabMetrics, 'fcpMs' | 'lcpMs' | 'tbtMs' | 'cls'>, device: LabDevice = 'desktop'): number | null {
  let sum = 0, weight = 0
  for (const metric of Object.keys(WEIGHTS) as Array<keyof typeof WEIGHTS>) {
    const value = lab[metric]
    if (value == null) return null
    sum += metricScore(metric, value, device) * WEIGHTS[metric]; weight += WEIGHTS[metric]
  }
  return Math.round(sum / weight * 100)
}

/** C2：多次量測取「LCP 中位數」那一次（WebPageTest 的 median run 作法：整次的數據一起取，不混不同次的指標）。 */
export function medianRunIndex(lcps: Array<number | null>): number {
  const ranked = lcps.map((value, index) => ({ value: value ?? Number.POSITIVE_INFINITY, index })).sort((a, b) => a.value - b.value || a.index - b.index)
  return ranked[Math.floor((ranked.length - 1) / 2)]!.index
}
