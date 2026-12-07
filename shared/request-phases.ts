/**
 * 請求時間分段的「哪一段變慢」（參考 Datadog API test 的 Timings 分段）。
 * 心跳已記 dns／connect／tls／ttfb／download（毫秒，keep-alive 重用連線時 connect、tls 為 null）；
 * 這裡把最近 24 小時的各段中位數對照前 6 天，指出增加最多的一段，讓人知道該看 DNS、網路、TLS 還是伺服器。
 */
export const REQUEST_PHASES = ['dns', 'connect', 'tls', 'ttfb', 'download'] as const
export type RequestPhase = typeof REQUEST_PHASES[number]

export type PhaseMedians = { samples: number } & Record<RequestPhase, number | null>

export interface PhaseChange { phase: RequestPhase; ratio: number; deltaMs: number }

export interface RequestPhaseSummary {
  recent: PhaseMedians
  baseline: PhaseMedians
  /** 最近 24 小時中位數最大的一段（沒有資料為 null） */
  slowest: RequestPhase | null
  /** 比平常明顯變慢、且增加最多的一段（至少 1.5 倍且多 20 ms）；沒有則 null */
  changed: PhaseChange | null
}

export const PHASE_BASELINE_MIN_SAMPLES = 20
export const PHASE_RECENT_MIN_SAMPLES = 3
export const PHASE_CHANGE_RATIO = 1.5
export const PHASE_CHANGE_MIN_MS = 20

const round = (value: number, digits = 0) => Math.round(value * 10 ** digits) / 10 ** digits

export function emptyPhaseMedians(): PhaseMedians {
  return { samples: 0, dns: null, connect: null, tls: null, ttfb: null, download: null }
}

export function summarizeRequestPhases(recent: PhaseMedians, baseline: PhaseMedians): RequestPhaseSummary {
  let slowest: RequestPhase | null = null
  for (const phase of REQUEST_PHASES) {
    const value = recent[phase]
    if (value !== null && (slowest === null || value > (recent[slowest] ?? -1))) slowest = phase
  }
  let changed: PhaseChange | null = null
  if (recent.samples >= PHASE_RECENT_MIN_SAMPLES && baseline.samples >= PHASE_BASELINE_MIN_SAMPLES) {
    for (const phase of REQUEST_PHASES) {
      const now = recent[phase], usual = baseline[phase]
      if (now === null || usual === null) continue
      const delta = now - usual
      // 平常接近 0 的段（例如 DNS 有快取）只看絕對增加量，比例以 1 ms 為下限避免除以 0
      const ratio = now / Math.max(usual, 1)
      if (delta < PHASE_CHANGE_MIN_MS || ratio < PHASE_CHANGE_RATIO) continue
      if (!changed || delta > changed.deltaMs) changed = { phase, ratio: round(ratio, 1), deltaMs: round(delta) }
    }
  }
  return { recent, baseline, slowest, changed }
}
