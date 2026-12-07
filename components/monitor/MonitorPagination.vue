<template>
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 my-4" :aria-label="$t('Monitor pagination')" data-testid="monitor-pagination">
    <span class="text-sm text-secondary">
      <template v-if="pageCount">{{ $t('Page {page} of {pages} · {total} monitors', { page, pages: pageCount, total }) }}</template>
      <template v-else>{{ $t('{count} on this page · {total} in this environment', { count, total }) }}</template>
    </span>
    <div class="flex flex-wrap items-center gap-2">
      <span class="sr-only">{{ $t('Page controls') }}</span>
      <label v-if="pageSize" class="flex items-center gap-1 text-sm text-secondary">{{ $t('Per page') }}
        <CommonAppNativeSelect :model-value="pageSize" class="select-field w-auto" data-testid="monitor-page-size" :aria-label="$t('Monitors per page')" @update:model-value="$emit('update:pageSize', Number($event))">
          <option v-for="size in sizes" :key="size" :value="size">{{ size }}</option>
        </CommonAppNativeSelect>
      </label>
      <button v-if="pageCount" class="btn btn-secondary" :disabled="!canBack||loading" :aria-label="$t('First page')" @click="$emit('first')">«</button>
      <button class="btn btn-secondary" :disabled="!canBack||loading" @click="$emit('back')">{{ $t('Previous page') }}</button>
      <button class="btn btn-secondary" :disabled="!hasMore||loading" @click="$emit('next')">{{ $t('Next page') }}</button>
    </div>
  </div>
</template>
<script setup lang="ts">
import { MONITOR_PAGE_SIZES } from '~/composables/useMonitorPage'
defineProps<{count:number;total:number;canBack:boolean;hasMore:boolean;loading:boolean;page?:number;pageCount?:number;pageSize?:number}>()
defineEmits<{back:[];next:[];first:[];'update:pageSize':[value:number]}>()
const sizes = MONITOR_PAGE_SIZES
</script>
