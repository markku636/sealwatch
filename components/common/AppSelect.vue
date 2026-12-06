<script setup lang="ts">
/**
 * 全站唯一的下拉選單元件（P9-U1）。所有 USelectMenu props、v-model、slots 原樣傳入。
 *
 * 2026-12-06 實測找到兩個根因（狀態頁截圖：清單窄、背景透明、頁尾文字透出）：
 *  1. 沒有 inheritAttrs:false —— Vue 會把呼叫端的 attrs（含 ui、class）再套一次到
 *     USelectMenu，且 attrs 在後、蓋掉本元件合併好的 :ui，所以這裡的樣式從未生效。
 *  2. main.css 沒有 `@import "@nuxt/ui"`，Nuxt UI 主題 class（bg-default、
 *     w-(--reka-…)）沒有被產生 → 背景透明、寬度沒對齊。這裡不改全域 import
 *     （會一次改變全站 Nuxt UI 元件外觀），改用本元件自己的 CSS 保證外觀。
 *
 * 呼叫端的 `ui` 是「追加」：預設 → 呼叫端 → 必要 class（見 utils/select-ui.ts）。
 */
import { mergeSelectUi } from '~/utils/select-ui'

defineOptions({ inheritAttrs: false })

const attrs = useAttrs()
const passAttrs = computed<Record<string, unknown>>(() => {
  const { ui: _ui, content: _content, ...rest } = attrs as Record<string, unknown>
  return rest
})
const content = computed<any>(() => ({
  side: 'bottom', sideOffset: 6, collisionPadding: 12,
  ...((attrs.content as Record<string, unknown>) || {}),
}))
const ui = computed<any>(() => mergeSelectUi(attrs.ui as Record<string, unknown> | undefined))
</script>

<template>
  <USelectMenu v-bind="passAttrs" :content="content" :ui="ui">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </USelectMenu>
</template>

<style>
/* 觸發框：與全站 .input-field 同一套外觀 */
.app-select-trigger {
  display: flex;
  width: 100%;
  min-height: 2.375rem;
  padding: 0.5rem 2.25rem 0.5rem 0.75rem;
  background-color: var(--bg-secondary, #fff);
  border: 1px solid var(--border-color, #d1d5db);
  border-radius: 0.375rem;
  color: var(--text-primary, #111827);
  font-size: 0.875rem;
  text-align: start;
  /* Nuxt UI 的 ring／ring-accented 在本專案沒有主題色，Tailwind 會退回 currentColor 畫出黑框 */
  box-shadow: none !important;
}
.app-select-trigger:focus-visible,
.app-select-trigger[data-state='open'] {
  outline: none;
  border-color: var(--uk-primary, #047857);
  box-shadow: 0 0 0 2px var(--uk-primary-soft, rgba(4, 120, 87, 0.15)) !important;
}
.app-select-trigger[data-disabled],
.app-select-trigger:disabled { opacity: 0.5; cursor: not-allowed; }

/* 彈出層：與觸發框同寬、不透明、在最上層 */
.app-select-content {
  z-index: 1000 !important;
  width: var(--reka-combobox-trigger-width);
  min-width: 12rem;
  max-width: calc(100vw - 24px);
  max-height: min(70vh, 32rem);
  /* 捲動交給 viewport：搜尋框固定在上方，虛擬捲動（P9-U5）也需要 viewport 是捲動容器 */
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background-color: var(--bg-secondary, #fff) !important;
  color: var(--text-primary, #111827);
  border: 1px solid var(--border-color, #d1d5db);
  border-radius: 0.5rem;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.15);
}
.app-select-content > :has(> [data-slot='viewport']) {
  /* Nuxt UI 在 content 與 viewport 之間包了一層 FocusScope div */
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
}
.app-select-content [data-slot='viewport'] {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}
.app-select-content [role='option'] {
  cursor: pointer;
  padding: 0.375rem 0.625rem;
  border-radius: 0.25rem;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.app-select-content [role='option'][data-highlighted] {
  background-color: var(--uk-primary-soft, rgba(4, 120, 87, 0.1));
}
.app-select-content [role='option'][data-state='checked'] { font-weight: 600; }
.app-select-content input {
  width: 100%;
  padding: 0.5rem 0.625rem;
  border-bottom: 1px solid var(--border-color, #d1d5db);
  background: transparent;
  color: inherit;
  outline: none;
}

/* Nuxt UI 的 trailing chevron 在此版本未正確釘在右側（實測 left:10px、overlap label）。 */
span.absolute.end-0 {
  left: auto !important;
  inset-inline-end: 0.5rem !important;
  right: 0.5rem !important;
}
</style>
