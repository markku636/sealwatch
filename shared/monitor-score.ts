// 心跳 ping 的顯示：分數型監控（網站安全健檢、兩站比較、舊的 site-audit／security-scan）的 ping 是 0–100 分，
// 其他型別是毫秒。列表、dashboard、報表都用這裡，不要各自寫一份型別清單（原本三處各自漏了 site-compare）。
import { isScoreMonitorType } from './monitor-types'

export interface PingLabel {
  kind: 'score' | 'response'
  /** i18n 鍵（呼叫端 `$t(label.key, label.params)`） */
  key: 'Score: {value}/100' | 'Response: {value}ms'
  params: { value: number }
}

export function pingUnit(type: string | null | undefined): '/100' | 'ms' {
  return isScoreMonitorType(type) ? '/100' : 'ms'
}

/** 沒有 ping（還沒檢查、或 ping 為 0／null）回 null，呼叫端自行決定要不要顯示「—」。 */
export function pingLabel(monitor: { type?: string | null; heartbeats?: Array<{ ping?: number | null }> | null }): PingLabel | null {
  const ping = monitor.heartbeats?.[0]?.ping
  if (typeof ping !== 'number' || !Number.isFinite(ping) || ping === 0) return null
  return isScoreMonitorType(monitor.type)
    ? { kind: 'score', key: 'Score: {value}/100', params: { value: Math.round(ping) } }
    : { kind: 'response', key: 'Response: {value}ms', params: { value: ping } }
}
