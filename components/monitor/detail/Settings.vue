<template>
  <!-- 設定摘要：常被問到的幾個值（間隔、逾時、重試、通知），完整設定在編輯頁 -->
  <section class="card card-body" data-testid="monitor-settings-summary">
    <div class="flex items-center justify-between gap-3 mb-3">
      <h3 class="text-base font-semibold text-gray-900 dark:text-gray-100">{{ $t('detailSettingsTitle') }}</h3>
      <NuxtLink v-if="canEdit" :to="`/monitors/${monitor.id}/edit`" class="text-sm link">{{ $t('Edit') }}</NuxtLink>
    </div>
    <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
      <div v-for="row in rows" :key="row.label" class="min-w-0">
        <dt class="text-xs text-gray-500 dark:text-gray-400">{{ row.label }}</dt>
        <dd class="text-gray-900 dark:text-gray-100 tabular-nums break-words">{{ row.value }}</dd>
      </div>
    </dl>
  </section>
</template>

<script setup lang="ts">
import { getMonitorTypeMeta } from '~/utils/monitor-type-meta'
import { intervalParts } from '~/utils/monitor-detail'

const props = defineProps<{ monitor: any; canEdit: boolean }>()
const { t } = (useI18n as any)()
const { format } = useDisplayTimezone()

function duration(seconds: unknown): string {
  const { unit, count } = intervalParts(Number(seconds))
  return t(unit === 'day' ? 'detailDurationDay' : unit === 'hour' ? 'detailDurationHour' : unit === 'minute' ? 'detailDurationMinute' : 'detailDurationSecond', { count })
}
const rows = computed(() => {
  const m = props.monitor
  const out: Array<{ label: string; value: string }> = [{ label: t('detailSettingType'), value: t(getMonitorTypeMeta(m.type).label) }]
  if (m.type !== 'push' && Number(m.interval) > 0) out.push({ label: t('detailSettingInterval'), value: duration(m.interval) })
  if (Number(m.timeout) > 0) out.push({ label: t('detailSettingTimeout'), value: duration(m.timeout) })
  if (typeof m.maxretries === 'number') out.push({ label: t('Retries'), value: String(m.maxretries) })
  if (m.maxretries > 0 && Number(m.retryInterval) > 0) out.push({ label: t('detailSettingRetryInterval'), value: duration(m.retryInterval) })
  if (Array.isArray(m.notifications)) out.push({ label: t('detailSettingNotifications'), value: m.notifications.length ? String(m.notifications.length) : t('detailSettingNone') })
  if (m.createdAt) out.push({ label: t('detailSettingCreated'), value: format(m.createdAt) })
  return out
})
</script>
