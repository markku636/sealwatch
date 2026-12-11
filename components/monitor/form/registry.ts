// 監控表單：型別 → 區塊元件的對照（計劃書 20261211-1845 §3）。
// 型別本身的資料（id／分組／名稱／預設間隔）在 shared/monitor-form-types.ts；shared 不能 import .vue，所以元件對照放這裡。
// 這一輪（P1）只抽出網站安全健檢相關區塊；其他型別的區塊仍寫在 MonitorForm.vue，之後分批搬進來（P3–P6）。
import SiteAuditSection from './types/SiteAuditSection.vue'
import WebsiteSecurityAuditSection from './types/WebsiteSecurityAuditSection.vue'
import BrunoSuiteSection from './types/BrunoSuiteSection.vue'

// 值型別刻意用 object：Vue 的 Component 型別在這裡會讓 vue-tsc 推導過深（TS2589）
export const MONITOR_FORM_SECTIONS: Readonly<Record<string, object>> = {
  'website-security-audit': WebsiteSecurityAuditSection,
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
