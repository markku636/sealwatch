/**
 * 全站下拉選單（AppSelect）的 ui class 合併規則（P9-U1）。
 * 預設 → 呼叫端 → 必要 class，依序串接；Nuxt UI 以 tailwind-merge 合併，衝突時後者勝出，
 * 所以呼叫端能追加樣式，但拿不掉同寬、不透明背景與最上層 stacking。
 */
export const SELECT_DEFAULT_UI: Readonly<Record<string, string>> = {
  base: 'app-select-trigger',
  content: '',
  item: '',
}

export const SELECT_ENFORCED_UI: Readonly<Record<string, string>> = {
  // 外觀由 AppSelect.vue 的 .app-select-* CSS 保證（Nuxt UI 主題 class 在本專案沒有被產生）
  base: 'app-select-trigger',
  content: 'app-select-content',
}

export function mergeSelectUi(callerUi?: Record<string, unknown> | null): Record<string, string> {
  const merged: Record<string, string> = {}
  const keys = new Set([...Object.keys(SELECT_DEFAULT_UI), ...Object.keys(SELECT_ENFORCED_UI), ...Object.keys(callerUi || {})])
  for (const key of keys) {
    const caller = typeof callerUi?.[key] === 'string' ? (callerUi[key] as string) : ''
    merged[key] = [SELECT_DEFAULT_UI[key] || '', caller, SELECT_ENFORCED_UI[key] || ''].filter(Boolean).join(' ')
  }
  return merged
}
