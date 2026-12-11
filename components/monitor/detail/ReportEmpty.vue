<template>
  <!-- 還沒有報告：說明第一份報告什麼時候會出現，並給「立即檢查」（取代只寫一句 No reports yet） -->
  <div class="rounded-lg border border-dashed border-gray-300 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-900/40 p-4 sm:p-5" data-testid="report-empty-state">
    <div class="flex items-start gap-3">
      <UIcon name="i-heroicons-clock" class="w-6 h-6 shrink-0 text-gray-400 dark:text-gray-500 mt-0.5" aria-hidden="true" />
      <div class="min-w-0 flex-1 space-y-1">
        <p class="font-medium text-gray-900 dark:text-gray-100">{{ title }}</p>
        <p class="text-sm text-gray-600 dark:text-gray-400" data-testid="report-empty-schedule">{{ scheduleText }}</p>
        <p v-if="canEdit && monitor.active && !compact" class="text-xs text-gray-500 dark:text-gray-400">{{ $t('detailEmptyCheckHint') }}</p>
        <div v-if="canEdit && !compact" class="flex flex-wrap gap-2 pt-2">
          <button v-if="monitor.active" type="button" class="btn btn-primary text-sm px-3 py-1.5" :disabled="checkingNow" data-testid="report-empty-check-now" @click="emit('check-now')">
            <UIcon name="i-heroicons-arrow-path" class="w-4 h-4 mr-1" :class="{ 'animate-spin': checkingNow }" />{{ checkingNow ? $t('Queuing…') : $t('Check now') }}
          </button>
          <button v-else type="button" class="btn btn-primary text-sm px-3 py-1.5" data-testid="report-empty-resume" @click="emit('resume')">
            <UIcon name="i-heroicons-play" class="w-4 h-4 mr-1" />{{ $t('Resume') }}
          </button>
          <slot name="actions" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { estimateNextCheck, intervalParts } from '~/utils/monitor-detail'

const props = defineProps<{
  monitor: any
  title: string
  lastCheckAt: string | null
  canEdit: boolean
  checkingNow: boolean
  /** 同頁已有另一個空狀態給了說明與按鈕時，這個只留標題與排程一句 */
  compact?: boolean
}>()
const emit = defineEmits<{ (e: 'check-now' | 'resume'): void }>()
const { t } = (useI18n as any)()
const { format } = useDisplayTimezone()

const scheduleText = computed(() => {
  if (!props.monitor.active) return t('detailEmptyPaused')
  const interval = Number(props.monitor.interval) || 0
  const next = estimateNextCheck(props.lastCheckAt, interval)
  if (next) return t('detailEmptyNextAt', { time: format(next) })
  const { unit, count } = intervalParts(interval)
  const every = t(unit === 'day' ? 'detailEveryDay' : unit === 'hour' ? 'detailEveryHour' : unit === 'minute' ? 'detailEveryMinute' : 'detailEverySecond', { count })
  return t('detailEmptyNextScheduled', { interval: every })
})
</script>
