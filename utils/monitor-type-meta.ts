// Label/icon metadata for monitor types only.
// This is intentionally NOT a scheduling-capability list: server/services/monitor/runtime-config.ts
// (supportedScheduledTypes) is the single source of truth for what the worker can run.

interface MonitorTypeMetaValue {
  label: string
  icon: string
}

export const MONITOR_TYPE_META: Record<string, MonitorTypeMetaValue> = {
  http: { label: 'HTTP(s)', icon: 'i-heroicons-globe-alt' },
  keyword: { label: 'HTTP Keyword', icon: 'i-heroicons-magnifying-glass' },
  'json-query': { label: 'JSON Query', icon: 'i-heroicons-code-bracket' },
  elk: { label: 'ELK / Elasticsearch', icon: 'i-heroicons-magnifying-glass-circle' },
  'visual-diff': { label: 'Visual diff', icon: 'i-heroicons-photo' },
  bruno: { label: 'Bruno', icon: 'i-heroicons-beaker' },
  'bruno-suite': { label: 'Bruno suite (multi-step)', icon: 'i-heroicons-queue-list' },
  'browser-flow': { label: 'Browser flow', icon: 'i-heroicons-cursor-arrow-rays' },
  'website-security-audit': { label: 'Website Security audit', icon: 'i-heroicons-shield-check' },
  'site-audit': { label: 'Website audit', icon: 'i-heroicons-magnifying-glass-circle' },
  'site-compare': { label: 'Compare two sites', icon: 'i-heroicons-arrows-right-left' },
  'security-scan': { label: 'Security scan', icon: 'i-heroicons-shield-check' },
  composite: { label: 'Composite (combine monitors)', icon: 'i-heroicons-squares-plus' },
  push: { label: 'Push', icon: 'i-heroicons-arrow-down-tray' },
  'grpc-keyword': { label: 'gRPC Keyword', icon: 'i-heroicons-signal' },
  tcp: { label: 'TCP Port', icon: 'i-heroicons-server' },
  ping: { label: 'Ping', icon: 'i-heroicons-wifi' },
  dns: { label: 'DNS', icon: 'i-heroicons-globe-americas' },
  websocket: { label: 'WebSocket', icon: 'i-heroicons-chat-bubble-left-right' },
  grpc: { label: 'gRPC health', icon: 'i-heroicons-signal' },
  docker: { label: 'Docker', icon: 'i-heroicons-cube' },
  mongodb: { label: 'MongoDB', icon: 'i-heroicons-circle-stack' },
  mysql: { label: 'MySQL', icon: 'i-heroicons-circle-stack' },
  postgres: { label: 'PostgreSQL', icon: 'i-heroicons-circle-stack' },
  sqlserver: { label: 'SQL Server', icon: 'i-heroicons-circle-stack' },
  redis: { label: 'Redis', icon: 'i-heroicons-circle-stack' },
  mqtt: { label: 'MQTT', icon: 'i-heroicons-queue-list' },
  kafka: { label: 'Kafka', icon: 'i-heroicons-queue-list' },
  'kafka-producer': { label: 'Kafka producer', icon: 'i-heroicons-queue-list' },
  rabbitmq: { label: 'RabbitMQ', icon: 'i-heroicons-queue-list' },
  steam: { label: 'Steam', icon: 'i-heroicons-puzzle-piece' },
  gamedig: { label: 'Game server', icon: 'i-heroicons-puzzle-piece' },
  snmp: { label: 'SNMP', icon: 'i-heroicons-chart-bar-square' },
  radius: { label: 'RADIUS', icon: 'i-heroicons-lock-closed' },
  'tailscale-ping': { label: 'Tailscale ping', icon: 'i-heroicons-paper-airplane' },
  'real-browser': { label: 'Real browser', icon: 'i-heroicons-computer-desktop' },
  group: { label: 'Group', icon: 'i-heroicons-folder' },
  manual: { label: 'Manual', icon: 'i-heroicons-hand-raised' },
  smtp: { label: 'SMTP', icon: 'i-heroicons-envelope' },
}

// 已合併成 website-security-audit 的舊型別：圖示／名稱仍保留（舊資料、API），但不出現在篩選清單
const LEGACY_FILTER_HIDDEN = new Set(['site-audit', 'security-scan'])

// All known types for the /monitors type filter dropdown (shares data with the list icons).
export const MONITOR_FILTER_TYPES: Array<{ value: string; label: string }> = Object.entries(
  MONITOR_TYPE_META,
).filter(([value]) => !LEGACY_FILTER_HIDDEN.has(value)).map(([value, meta]) => ({ value, label: meta.label }))

// Reserved for R4: MonitorForm will switch its monitorTypes dropdown to this list.
// Defined here now so the form and the list filter can eventually share one source of labels.
export const MONITOR_FORM_TYPES: Array<{ value: string; label: string }> = Object.entries(
  MONITOR_TYPE_META,
).map(([value, meta]) => ({ value, label: meta.label }))

export function getMonitorTypeMeta(type: string): MonitorTypeMetaValue {
  return (
    MONITOR_TYPE_META[type] ?? {
      label: type,
      icon: 'i-heroicons-question-mark-circle',
    }
  )
}
