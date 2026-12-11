// shared/monitor-form-types.ts — 「新增／編輯監控」表單的型別登錄表（純資料＋純函式）。
// 2026-12-11（計劃書 docs/plans/20261211-1845-monitor-form-modular-security-types.md）：
// - 下拉選單改讀這裡、用 <optgroup> 分組；型別 → 區塊元件的對照在 components/monitor/form/registry.ts（shared 不能 import .vue）。
// - 「網站健檢」與「安全掃描」在下拉只有一項：網站安全健檢（website-security-audit，下稱 WSA）；表單內兩個勾選決定跑哪一半。
//   ?type=security-scan／?type=site-audit 是深連結別名（預設只勾對應那半），不是新的後端型別。
// - buildWsaBody() 是 WSA 設定的唯一組法：表單與工具頁（/security-scan、/site-audit 的「排程」）共用。
// 注意：utils/ 不要 import 這個檔的值（nuxi build 會解析失敗，見 0415 計劃書 I3-3）；pages／components 用 #shared/ 匯入。
import { CREATABLE_MONITOR_TYPES, LEGACY_MONITOR_TYPES } from './monitor-types'

export const WSA_TYPE = 'website-security-audit'

/** 下拉的分組順序（optgroup） */
export const MONITOR_FORM_GROUPS = [
  { id: 'http', labelKey: 'HTTP' },
  { id: 'website-security', labelKey: 'Website & security' },
  { id: 'compare', labelKey: 'Compare & combine' },
  { id: 'network', labelKey: 'Network' },
  { id: 'service', labelKey: 'Services' },
  { id: 'other', labelKey: 'Other' },
] as const

export type MonitorFormGroupId = (typeof MONITOR_FORM_GROUPS)[number]['id']

export interface MonitorFormTypeEntry {
  id: string
  group: MonitorFormGroupId
  /** 要翻譯的顯示名稱（locales/*.json 的鍵） */
  labelKey?: string
  /** 不翻譯的產品名（HTTP(s)、MongoDB…） */
  label?: string
  /** 新增時的預設檢查間隔（秒） */
  defaultInterval: number
}

const DAILY = 86400
const MINUTE = 60

/**
 * 表單下拉列出的全部型別（含只為相容保留、worker 尚未排程的型別；那些在下拉標「(unsupported)」）。
 * 已合併的舊型別（site-audit／security-scan）不在這裡：它們只當深連結別名。
 */
export const MONITOR_FORM_TYPES: readonly MonitorFormTypeEntry[] = [
  // HTTP
  { id: 'http', group: 'http', label: 'HTTP(s)', defaultInterval: MINUTE },
  { id: 'keyword', group: 'http', label: 'HTTP(s) - Keyword', defaultInterval: MINUTE },
  { id: 'json-query', group: 'http', label: 'HTTP(s) - JSON Query', defaultInterval: MINUTE },
  { id: 'elk', group: 'http', label: 'ELK / Elasticsearch', defaultInterval: MINUTE },
  { id: 'bruno', group: 'http', labelKey: 'Bruno (.bru request)', defaultInterval: MINUTE },
  { id: 'bruno-suite', group: 'http', labelKey: 'Bruno suite (multi-step)', defaultInterval: 15 * MINUTE },
  { id: 'browser-flow', group: 'http', labelKey: 'Browser flow (declarative steps)', defaultInterval: MINUTE },
  { id: 'visual-diff', group: 'http', labelKey: 'Layout (Visual Diff)', defaultInterval: MINUTE },
  // 網站與安全：只有一項
  { id: WSA_TYPE, group: 'website-security', labelKey: 'Website & security audit', defaultInterval: DAILY },
  // 比較與組合
  { id: 'site-compare', group: 'compare', labelKey: 'Compare two sites (scored)', defaultInterval: DAILY },
  { id: 'composite', group: 'compare', labelKey: 'Composite (combine monitors)', defaultInterval: MINUTE },
  // 網路
  { id: 'tcp', group: 'network', labelKey: 'TCP Port', defaultInterval: MINUTE },
  { id: 'ping', group: 'network', label: 'Ping', defaultInterval: MINUTE },
  { id: 'dns', group: 'network', label: 'DNS', defaultInterval: MINUTE },
  { id: 'websocket', group: 'network', label: 'WebSocket', defaultInterval: MINUTE },
  { id: 'grpc', group: 'network', labelKey: 'gRPC health', defaultInterval: MINUTE },
  { id: 'grpc-keyword', group: 'network', label: 'gRPC(s) - Keyword', defaultInterval: MINUTE },
  { id: 'snmp', group: 'network', label: 'SNMP', defaultInterval: MINUTE },
  { id: 'radius', group: 'network', label: 'Radius', defaultInterval: MINUTE },
  { id: 'tailscale-ping', group: 'network', label: 'Tailscale Ping', defaultInterval: MINUTE },
  // 服務
  { id: 'docker', group: 'service', labelKey: 'Docker Container', defaultInterval: MINUTE },
  { id: 'mongodb', group: 'service', label: 'MongoDB', defaultInterval: MINUTE },
  { id: 'mysql', group: 'service', label: 'MySQL/MariaDB', defaultInterval: MINUTE },
  { id: 'postgres', group: 'service', label: 'PostgreSQL', defaultInterval: MINUTE },
  { id: 'sqlserver', group: 'service', label: 'SQL Server', defaultInterval: MINUTE },
  { id: 'redis', group: 'service', label: 'Redis', defaultInterval: MINUTE },
  { id: 'mqtt', group: 'service', label: 'MQTT', defaultInterval: MINUTE },
  { id: 'kafka', group: 'service', labelKey: 'Kafka Producer', defaultInterval: MINUTE },
  { id: 'rabbitmq', group: 'service', label: 'RabbitMQ', defaultInterval: MINUTE },
  { id: 'steam', group: 'service', labelKey: 'Steam Game Server', defaultInterval: MINUTE },
  { id: 'gamedig', group: 'service', labelKey: 'Game Server (GameDig)', defaultInterval: MINUTE },
  // 其他
  { id: 'push', group: 'other', label: 'Push', defaultInterval: MINUTE },
]

/**
 * 各型別在表單外殼的共用行為（P6：原本散在 MonitorForm.vue 的型別集合 showUrlField、showHostnameField、showPortField…）。
 * 含已合併的舊型別 site-audit／security-scan（編輯 DB 裡殘留的舊資料時仍會走到）；沒列到的型別全部是 false。
 */
export interface MonitorFormTraits {
  /** 外殼顯示 URL 欄，送出時帶 url／method／keyword／headers／驗證等 URL 類欄位 */
  urlField?: boolean
  hostnameField?: boolean
  portField?: boolean
  /** 外殼顯示斷言編輯器與「Test request and assertions」，並有憑證到期通知（HTTP 群） */
  httpSettings?: boolean
  /** 編輯時 URL 存在 body JSON 裡，要還原到 URL 欄 */
  bodyUrl?: boolean
  /** 外殼畫進階設定 JSON（網站安全健檢與舊型別；browser-flow／兩站比較的在各自區塊內） */
  advancedConfig?: boolean
  /** 顯示「Monitor Conditions 沒有執行」的說明 */
  conditions?: boolean
  /** 不支援「同時段異常慢」告警（分數型、push、組合監控） */
  noLatencyAnomaly?: boolean
}

export const MONITOR_FORM_TRAITS: Readonly<Record<string, MonitorFormTraits>> = {
  http: { urlField: true, httpSettings: true },
  keyword: { urlField: true, httpSettings: true },
  'json-query': { urlField: true, httpSettings: true },
  elk: { urlField: true, httpSettings: true },
  'visual-diff': { urlField: true, bodyUrl: true, conditions: true },
  'browser-flow': { urlField: true, bodyUrl: true },
  [WSA_TYPE]: { urlField: true, bodyUrl: true, advancedConfig: true, noLatencyAnomaly: true },
  'site-audit': { urlField: true, bodyUrl: true, advancedConfig: true, noLatencyAnomaly: true },
  'security-scan': { urlField: true, bodyUrl: true, advancedConfig: true, noLatencyAnomaly: true },
  'site-compare': { urlField: true, noLatencyAnomaly: true },
  composite: { noLatencyAnomaly: true },
  push: { noLatencyAnomaly: true },
  websocket: { urlField: true },
  tcp: { hostnameField: true, portField: true, conditions: true },
  ping: { hostnameField: true },
  dns: { hostnameField: true, conditions: true },
  grpc: { hostnameField: true, portField: true },
  'grpc-keyword': { conditions: true },
  snmp: { conditions: true },
  radius: { hostnameField: true, portField: true },
  'tailscale-ping': { hostnameField: true },
  mqtt: { hostnameField: true, portField: true, conditions: true },
  kafka: { hostnameField: true, portField: true },
  rabbitmq: { hostnameField: true, portField: true },
  steam: { hostnameField: true, portField: true },
  gamedig: { hostnameField: true, portField: true },
}

export function monitorFormTraits(type: string | null | undefined): MonitorFormTraits {
  return MONITOR_FORM_TRAITS[String(type)] ?? {}
}

export function monitorFormTypeEntry(type: string | null | undefined): MonitorFormTypeEntry | undefined {
  return MONITOR_FORM_TYPES.find(entry => entry.id === type)
}

/** 新增時的預設間隔；舊的分數型別（site-audit／security-scan）仍是每天一次 */
export function defaultIntervalForType(type: string | null | undefined): number {
  if ((LEGACY_MONITOR_TYPES as readonly string[]).includes(String(type))) return DAILY
  return monitorFormTypeEntry(type)?.defaultInterval ?? MINUTE
}

// ── 網站安全健檢（WSA）的兩半 ─────────────────────────────────────────────

export interface WsaParts {
  audit: boolean
  security: boolean
}

/** 深連結別名 → 預設勾選；不是後端型別 */
export const WSA_TYPE_ALIASES = {
  'security-scan': { audit: false, security: true },
  'site-audit': { audit: true, security: false },
} as const satisfies Record<string, WsaParts>

export type WsaTypeAlias = keyof typeof WSA_TYPE_ALIASES

/** `?type=` 的值對應到哪幾半；不是 WSA 或別名就回 null */
export function wsaModeFromAlias(type: string | null | undefined): WsaParts | null {
  if (type === WSA_TYPE) return { audit: true, security: true }
  const alias = WSA_TYPE_ALIASES[String(type) as WsaTypeAlias]
  return alias ? { ...alias } : null
}

/** `/monitors/add?type=` 白名單：可建立的型別＋兩個別名 */
export const CREATE_TYPE_QUERY_VALUES: readonly string[] = [...CREATABLE_MONITOR_TYPES, ...Object.keys(WSA_TYPE_ALIASES)]

export interface CreateTypeQuery {
  type: string
  /** 只有 WSA（含別名）才有 */
  wsaParts?: WsaParts
}

/** 解析 `?type=`：別名一律轉成 WSA＋預設勾選；不在白名單回 null（表單維持預設 http） */
export function resolveCreateTypeQuery(raw: unknown): CreateTypeQuery | null {
  if (typeof raw !== 'string' || !CREATE_TYPE_QUERY_VALUES.includes(raw)) return null
  const wsaParts = wsaModeFromAlias(raw)
  return wsaParts ? { type: WSA_TYPE, wsaParts } : { type: raw }
}

/** `?url=` 預填：只接受 http／https 的絕對網址，其他一律丟掉 */
export function prefillUrlFromQuery(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const value = raw.trim()
  if (!value || value.length > 8192) return ''
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? value : ''
  } catch {
    return ''
  }
}

/** 表單 body（JSON 字串或物件）→ 物件；壞掉的 JSON、陣列、null 都當成空物件 */
export function parseConfigObject(body: unknown): Record<string, any> {
  if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, any>
  if (typeof body !== 'string' || !body.trim()) return {}
  try {
    const parsed = JSON.parse(body)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export function withoutUndefined<T extends Record<string, unknown>>(value: T): T {
  for (const key of Object.keys(value)) if (value[key] === undefined) delete value[key]
  return value
}

/** 從既有設定還原兩個勾選（編輯時用）：只有明確 `enabled: false` 才算關 */
export function wsaPartsFromBody(body: unknown): WsaParts {
  const config = parseConfigObject(body)
  return { audit: config.audit?.enabled !== false, security: config.security?.enabled !== false }
}

/** 新增時依預設勾選產生的初始 body；兩半都開＝空字串（沿用原本「沒有設定」的行為） */
export function wsaInitialBody(parts: WsaParts): string {
  if (parts.audit && parts.security) return ''
  return JSON.stringify({
    ...(parts.audit ? {} : { audit: { enabled: false } }),
    ...(parts.security ? {} : { security: { enabled: false } }),
  }, null, 2)
}

export type WsaPartConfig = Record<string, unknown>

export interface WsaBodyInput {
  url?: string | null
  /** false＝這一半關閉（存成 `{ enabled: false }`）；undefined＝用預設（開） */
  audit?: WsaPartConfig | false
  security?: WsaPartConfig | false
  /** 其他鍵原樣保留（後端 schema 是 strict，多出來的鍵會被拒絕並回報給使用者，不在這裡默默丟掉） */
  [key: string]: unknown
}

function wsaPart(part: WsaPartConfig | false | undefined): WsaPartConfig | undefined {
  if (part === undefined || part === null) return undefined
  if (part === false) return { enabled: false }
  if (typeof part !== 'object' || Array.isArray(part)) return part as WsaPartConfig
  // enabled: true 是預設值，不寫進設定；只有 false 要保留
  const { enabled, ...rest } = part
  return withoutUndefined({ ...rest, ...(enabled === false ? { enabled: false } : {}) })
}

/**
 * 組出 WSA 監控的 body（JSON 字串）。與 server/services/monitor/checkers/website-security-audit-checker.ts 的
 * websiteSecurityAuditConfigSchema 相容：`{ url?, audit?, security? }`，`enabled: false` 關掉一半。
 */
export function buildWsaBody(input: WsaBodyInput): string {
  const { url, audit, security, ...rest } = input
  const trimmedUrl = typeof url === 'string' ? url.trim() : ''
  const auditPart = wsaPart(audit)
  const securityPart = wsaPart(security)
  return JSON.stringify({
    ...rest,
    ...(trimmedUrl ? { url: trimmedUrl } : {}),
    ...(auditPart ? { audit: auditPart } : {}),
    ...(securityPart ? { security: securityPart } : {}),
  })
}

/** 工具頁「在監控表單中調整後建立」的連結：別名＋預填網址 */
export function monitorFormLinkFor(alias: WsaTypeAlias, url: string): string {
  const query = new URLSearchParams({ type: alias })
  const prefill = prefillUrlFromQuery(url)
  if (prefill) query.set('url', prefill)
  return `/monitors/add?${query.toString()}`
}

// ── 型別區塊元件的共同介面（components/monitor/form/types/*.vue） ─────────────────

/** 每個型別區塊都吃同一組 props；modelValue 是外殼的 form.body（JSON 字串） */
export interface MonitorFormSectionProps {
  modelValue: string
  /** 欄位型區塊（HTTP 群等）用：外殼的 form；寫入一律 emit('update:field', key, value) */
  form?: Record<string, any>
  loading?: boolean
  mode?: 'create' | 'edit'
  configuredFields?: string[]
}

/**
 * 區塊用 defineExpose 公開的方法：外殼送出時依序呼叫可見區塊的 validate()（回錯誤訊息或 null，
 * 錯誤要畫在區塊內並帶 data-form-error，外殼用 revealFormError 捲過去），通過後再呼叫 serialize(data)。
 */
export interface MonitorFormSectionApi {
  validate(): string | null
  serialize(data: Record<string, unknown>): void
  /** 選用：送出前要先把區塊內的編輯序列化回 form（Bruno UI 模式 → .bru）；失敗要 throw */
  sync?(): Promise<void>
  /** 選用：「環境變數」對話框插入 token（Bruno 編輯器最後聚焦的欄位）；區塊沒有就回到 URL 欄 */
  insertVariable?(token: string): void
}

/** 外殼 provide、區塊 inject 的共用內容（試跑結果、環境 ID、既有監控資料） */
export const MONITOR_FORM_CONTEXT_KEY = 'monitorFormContext'
export interface MonitorFormContext {
  /** 編輯時的既有監控（新增時是 undefined）；只用來還原區塊自己的狀態，不要改它 */
  initialData?: any
  environmentId?: number
  trialLoading: boolean
  trialError: string
  trialResult: any
  /** 觸發外殼的「試跑」（handleSubmit(true)） */
  runTrial(): void
}

/** 數字欄位：四捨五入後夾在 [min, max]，不是數字就用 fallback */
export function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const value = Math.round(Number(raw))
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}
