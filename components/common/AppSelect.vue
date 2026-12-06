<script setup lang="ts">
/**
 * Shared select-menu shell: consistent popup background, stacking, trigger
 * padding (so the chevron never overlaps the label) and clickable items.
 * All USelectMenu props, v-model and slots pass through.
 */
const attrs = useAttrs()
const content = computed<any>(() => ({
  side: 'bottom', sideOffset: 6, collisionPadding: 12,
  ...((attrs.content as Record<string, unknown>) || {}),
}))
const ui = computed<any>(() => ({
  base: 'w-full pr-10 text-gray-900 dark:text-white placeholder:text-gray-500 dark:placeholder:text-gray-400',
  content: 'z-[100] bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 shadow-xl ring-1 ring-black/10 dark:ring-white/10 max-h-[min(70vh,32rem)] overflow-y-auto w-[var(--reka-select-trigger-width)]',
  item: 'cursor-pointer text-gray-900 dark:text-gray-100 data-[highlighted]:bg-gray-100 dark:data-[highlighted]:bg-gray-800',
  ...((attrs.ui as Record<string, unknown>) || {}),
}))
</script>

<template>
  <USelectMenu v-bind="$attrs" :content="content" :ui="ui">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </USelectMenu>
</template>

<style>
/* Nuxt UI 的 trailing chevron 在此版本未正確釘在右側（實測 left:10px、overlap label）。
   scoped 的 data-v 對 USelectMenu 內部結構不生效，故用全域規則釘回右側，讓 icon 不壓到字。 */
span.absolute.end-0 {
  left: auto !important;
  inset-inline-end: 0.5rem !important;
  right: 0.5rem !important;
}
</style>
