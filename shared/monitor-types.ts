// shared/monitor-types.ts — 監控型別的唯一清單（P4 型別註冊表，第一步）。
// 新增型別時：改這裡＋checker.ts 的 case＋utils/monitor-type-meta.ts 的 label/icon；
// tests/monitor-type-registry.test.ts 會檢查三者一致，並檢查排程 SQL 白名單由本清單產生。

/** 有可取消、有資源上限的排程 checker，worker 會從 PG 佇列領取。 */
export const SCHEDULED_MONITOR_TYPES = [
  'http', 'keyword', 'json-query', 'elk', 'bruno', 'visual-diff', 'browser-flow', 'site-audit', 'site-compare', 'security-scan', 'composite', 'tcp', 'dns',
] as const

/** 由外部回報、不排程的型別。 */
export const PUSH_MONITOR_TYPES = ['push'] as const

/** 新增監控時可選的型別（排程型別＋push）；順序即建立頁的顯示順序。 */
export const CREATABLE_MONITOR_TYPES = [
  'http', 'keyword', 'json-query', 'elk', 'bruno', 'browser-flow', 'site-audit', 'site-compare', 'security-scan', 'visual-diff', 'composite', 'tcp', 'dns', 'push',
] as const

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
