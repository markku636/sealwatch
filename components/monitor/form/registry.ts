// 監控表單：型別 → 區塊元件的對照（計劃書 20261211-1845 §3）。
// 型別本身的資料（id／分組／名稱／預設間隔）在 shared/monitor-form-types.ts；shared 不能 import .vue，所以元件對照放這裡。
// P1 抽出網站安全健檢區塊；P3 起其他型別分批搬進來（P3 HTTP 群、P4 bruno／browser-flow…、P5 網路群、P6 服務群）。
// 欄位型區塊（HTTP 群等）吃外殼的 form（props.form）並用 update:field 寫回，見 composables/useMonitorFormFields.ts。
import BrowserFlowSection from './types/BrowserFlowSection.vue'
import BrunoSection from './types/BrunoSection.vue'
import CompositeSection from './types/CompositeSection.vue'
import HttpSection from './types/HttpSection.vue'
import DatabaseSection from './types/DatabaseSection.vue'
import DockerSection from './types/DockerSection.vue'
import DnsSection from './types/DnsSection.vue'
import GamedigSection from './types/GamedigSection.vue'
import GrpcKeywordSection from './types/GrpcKeywordSection.vue'
import GrpcSection from './types/GrpcSection.vue'
import KafkaSection from './types/KafkaSection.vue'
import MqttSection from './types/MqttSection.vue'
import PingSection from './types/PingSection.vue'
import RadiusSection from './types/RadiusSection.vue'
import SnmpSection from './types/SnmpSection.vue'
import TcpSection from './types/TcpSection.vue'
import WebsocketSection from './types/WebsocketSection.vue'
import SiteAuditSection from './types/SiteAuditSection.vue'
import SiteCompareSection from './types/SiteCompareSection.vue'
import VisualDiffSection from './types/VisualDiffSection.vue'
import WebsiteSecurityAuditSection from './types/WebsiteSecurityAuditSection.vue'
import BrunoSuiteSection from './types/BrunoSuiteSection.vue'

// 值型別刻意用 object：Vue 的 Component 型別在這裡會讓 vue-tsc 推導過深（TS2589）
export const MONITOR_FORM_SECTIONS: Readonly<Record<string, object>> = {
  'website-security-audit': WebsiteSecurityAuditSection,
  // HTTP 群：同一個區塊（keyword／json-query 專屬欄位在區塊內依型別顯示）
  http: HttpSection,
  keyword: HttpSection,
  'json-query': HttpSection,
  elk: HttpSection,
  bruno: BrunoSection,
  'browser-flow': BrowserFlowSection,
  'visual-diff': VisualDiffSection,
  'site-compare': SiteCompareSection,
  composite: CompositeSection,
  // 網路群（tailscale-ping 沒有專屬欄位，只用外殼的 hostname）
  tcp: TcpSection,
  ping: PingSection,
  dns: DnsSection,
  websocket: WebsocketSection,
  grpc: GrpcSection,
  'grpc-keyword': GrpcKeywordSection,
  snmp: SnmpSection,
  radius: RadiusSection,
  // 服務群（rabbitmq／steam／push／tailscale-ping 沒有專屬欄位）
  docker: DockerSection,
  mqtt: MqttSection,
  kafka: KafkaSection,
  gamedig: GamedigSection,
  mongodb: DatabaseSection,
  mysql: DatabaseSection,
  postgres: DatabaseSection,
  sqlserver: DatabaseSection,
  redis: DatabaseSection,
  // 已合併的舊型別：DB 若還有（正常會在啟動時轉成 WSA），編輯時整份 body 就是健檢設定
  'site-audit': SiteAuditSection,
  // Bruno 測試套件（多步）：選既有 collection＋排序＋失敗策略（計劃書 20261212-0010）
  'bruno-suite': BrunoSuiteSection,
}

/** 這個型別有沒有抽出去的區塊元件；沒有就回 null（外殼照舊畫） */
export function monitorFormSectionFor(type: string | null | undefined): object | null {
  return MONITOR_FORM_SECTIONS[String(type)] ?? null
}

// Nuxt 會把 components/ 底下的 .ts 也當元件掃描；給一個 default export，產生的型別宣告才不會出錯。
export default MONITOR_FORM_SECTIONS
