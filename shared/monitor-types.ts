// shared/monitor-types.ts — 監控型別的唯一清單（P4 型別註冊表，第一步）。
// 新增型別時：改這裡＋checker.ts 的 case＋utils/monitor-type-meta.ts 的 label/icon；
// tests/monitor-type-registry.test.ts 會檢查三者一致，並檢查排程 SQL 白名單由本清單產生。

/** 有可取消、有資源上限的排程 checker，worker 會從 PG 佇列領取。 */
export const SCHEDULED_MONITOR_TYPES = [
  'http', 'keyword', 'json-query', 'elk', 'bruno', 'bruno-suite', 'visual-diff', 'browser-flow', 'website-security-audit', 'site-audit', 'site-compare', 'security-scan', 'composite', 'tcp', 'dns', 'websocket', 'grpc',
] as const

/** 由外部回報、不排程的型別。 */
export const PUSH_MONITOR_TYPES = ['push'] as const

/**
 * 新增監控時可選的型別（排程型別＋push）；順序即建立頁的顯示順序。
 * site-audit／security-scan 已合併成 website-security-audit（2026-12-08）：舊值仍可執行（SCHEDULED），但不再提供新建，
 * API 收到舊值會轉成合併類型（toWebsiteSecurityAudit）。
 */
export const CREATABLE_MONITOR_TYPES = [
  'http', 'keyword', 'json-query', 'elk', 'bruno', 'bruno-suite', 'browser-flow', 'website-security-audit', 'site-compare', 'visual-diff', 'composite', 'tcp', 'dns', 'websocket', 'grpc', 'push',
] as const

/** 已合併、只為相容保留的舊型別（不出現在新增表單與篩選清單） */
export const LEGACY_MONITOR_TYPES = ['site-audit', 'security-scan'] as const

/** 心跳 ping 是 0–100 分數（不是毫秒）的型別 */
export const SCORE_MONITOR_TYPES = ['website-security-audit', 'site-audit', 'security-scan', 'site-compare'] as const
export function isScoreMonitorType(type: string | null | undefined): boolean {
  return (SCORE_MONITOR_TYPES as readonly string[]).includes(String(type))
}

/** 目前 runtime 支援（排程或 push）的型別；其餘舊型別在表單上標 unsupported。 */
export const RUNTIME_SUPPORTED_MONITOR_TYPES = [...SCHEDULED_MONITOR_TYPES, ...PUSH_MONITOR_TYPES] as const

export type ScheduledMonitorType = (typeof SCHEDULED_MONITOR_TYPES)[number]
export type CreatableMonitorType = (typeof CREATABLE_MONITOR_TYPES)[number]

export function isScheduledMonitorType(type: string | null | undefined): type is ScheduledMonitorType {
  return (SCHEDULED_MONITOR_TYPES as readonly string[]).includes(String(type))
}

export function isRuntimeSupportedMonitorType(type: string | null | undefined): boolean {
  return (RUNTIME_SUPPORTED_MONITOR_TYPES as readonly string[]).includes(String(type))
}
