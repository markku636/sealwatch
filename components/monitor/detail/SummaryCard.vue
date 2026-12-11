<template>
  <!-- 摘要卡：數字為主、標籤與說明為輔；所有卡同高（grid 拉齊） -->
  <div class="stat-card !text-left flex flex-col h-full !p-4" data-testid="detail-summary-card">
    <div class="flex items-center justify-between gap-2 min-h-[1.5rem]">
      <span class="text-sm font-medium text-gray-600 dark:text-gray-400">{{ label }}</span>
      <slot name="badge" />
    </div>
    <div class="mt-1 font-bold tabular-nums leading-tight" :class="[tone || 'text-gray-900 dark:text-gray-100', large ? 'text-3xl' : 'text-2xl']">
      <slot />
    </div>
    <div v-if="hint || $slots.hint" class="mt-auto pt-1 text-xs text-gray-500 dark:text-gray-400">
      <slot name="hint">{{ hint }}</slot>
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{ label: string; hint?: string; tone?: string; large?: boolean }>()
</script>
