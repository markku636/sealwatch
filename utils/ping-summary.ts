/** Average ping of the latest bounded observations; failed/unknown rows are ignored. */
// 分數型檢查（健檢、安全掃描、比較）的 ping 是分數：失敗的那幾次正是低分，不能排除
const SCORE_CODE = /^(AUDIT_|SCAN_|COMPARE_|WSA_)/

export function recentAveragePing(heartbeats: Array<{ ping?: unknown; status?: unknown; checkCode?: unknown }> | null | undefined, limit = 10): number | null {
  if (!Array.isArray(heartbeats)) return null
  // 失敗的檢查（status 0）的 ping 是「失敗前花了多久」（常是逾時），算進平均會讓正常的回應時間看起來很慢
  const values = heartbeats.slice(-Math.max(1, Math.min(50, limit)))
    .filter(row => row?.status === undefined || Number(row.status) !== 0 || SCORE_CODE.test(String(row?.checkCode ?? '')))
    .map(row => row?.ping)
    .filter(value => value !== null && value !== undefined && value !== '')
    .map(value => Number(value))
    .filter(value => Number.isFinite(value) && value >= 0 && value <= 300000)
  if (!values.length) return null
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
}

export interface PingSparkline { points: string; min: number; max: number; count: number }

/**
 * 狀態頁的回應時間小趨勢線：最近（最多 30 筆）有 ping 的心跳，縮放到 width×height 的折線座標。
 * 少於 3 筆不畫（看不出趨勢）；全部一樣時畫在中間的水平線。
 */
export function pingSparkline(heartbeats: Array<{ ping?: unknown; status?: unknown }> | null | undefined, width = 64, height = 16, limit = 30): PingSparkline | null {
  if (!Array.isArray(heartbeats)) return null
  const values = heartbeats.slice(-Math.max(3, Math.min(100, limit)))
    .filter(row => row?.status === undefined || Number(row.status) === 1)
    .map(row => row?.ping)
    .filter(value => value !== null && value !== undefined && value !== '')
    .map(value => Number(value))
    .filter(value => Number.isFinite(value) && value >= 0 && value <= 300000)
  if (values.length < 3) return null
  const min = Math.min(...values), max = Math.max(...values), span = max - min
  const step = width / (values.length - 1)
  const pad = 1.5
  const points = values.map((value, index) => {
    const x = Math.round(index * step * 10) / 10
    const y = span === 0 ? height / 2 : Math.round((pad + (height - 2 * pad) * (1 - (value - min) / span)) * 10) / 10
    return `${x},${y}`
  }).join(' ')
  return { points, min: Math.round(min), max: Math.round(max), count: values.length }
}
