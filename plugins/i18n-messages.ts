/**
 * 多語系訊息註冊：啟動時同步載入常用 4 語，避免首屏 key 閃爍。
 * 其他 69 語由 LanguageSelector／composables/useLocaleMessages.ts 懶載入。
 * 同步 Plugin 避免延遲 app hydration（非同步 plugin 曾讓 mm list 按鈕在測試中失效）。
 */
import en from '~/locales/en.json'
import zhTW from '~/locales/zh-TW.json'
import zhCN from '~/locales/zh-CN.json'
import ja from '~/locales/ja.json'

const messages: Record<string, Record<string, string>> = {
  en: en as Record<string, string>,
  'zh-TW': zhTW as Record<string, string>,
  'zh-CN': zhCN as Record<string, string>,
  ja: ja as Record<string, string>,
}

export default defineNuxtPlugin(nuxtApp => {
  const i18n = (nuxtApp as any).$i18n
  if (!i18n || typeof i18n.mergeLocaleMessage !== 'function') return
  for (const [code, values] of Object.entries(messages)) {
    i18n.mergeLocaleMessage(code, values)
  }
})
