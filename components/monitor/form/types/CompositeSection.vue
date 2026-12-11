<template>
  <div class="section-card space-y-3" data-testid="composite-settings">
    <h2 class="section-title">{{ $t('Combine monitors') }}</h2>
    <p class="text-sm text-secondary">{{ $t('This monitor is UP or DOWN based on the current status of the monitors below. It sends no requests of its own; monitors in maintenance or still pending are not counted.') }}</p>
    <div class="form-group">
      <label class="input-label">{{ $t('Monitors') }} <span class="text-red-400">*</span></label>
      <CommonAppSelect
        v-model="compositeChildren"
        :items="compositeOptions"
        multiple
        searchable
        value-key="value"
        :placeholder="$t('Pick monitors to combine…')"
        :search-placeholder="$t('Search monitors…')"
        :virtualize="compositeOptions.length > 50 ? { estimateSize: 36, overscan: 8 } : false"
        :disabled="loading"
        data-testid="composite-children"
      />
      <p class="text-xs text-secondary mt-1">{{ $t('{count} selected', { count: compositeChildren.length }) }}</p>
    </div>
    <div class="grid gap-4 md:grid-cols-2">
      <div class="form-group">
        <label class="input-label">{{ $t('Rule') }}</label>
        <CommonAppNativeSelect v-model="compositeRule" class="select-field" :aria-label="$t('Rule')" :disabled="loading" data-testid="composite-rule">
          <option value="all">{{ $t('All must be up') }}</option>
          <option value="any">{{ $t('At least one up') }}</option>
          <option value="atLeast">{{ $t('At least N up') }}</option>
        </CommonAppNativeSelect>
      </div>
      <div v-if="compositeRule === 'atLeast'" class="form-group">
        <label class="input-label">N</label>
        <input v-model.number="compositeMin" type="number" min="1" :max="Math.max(1, compositeChildren.length)" class="input-field" aria-label="N" :disabled="loading" data-testid="composite-min" />
      </div>
    </div>
    <p v-if="compositeError" role="alert" data-form-error class="text-sm text-red-400">{{ compositeError }}</p>
  </div>
</template>

<script setup lang="ts">
// 組合監控：由其他監控的目前狀態決定，不對外送請求。子監控／規則／N 存在這裡，送出時組成 body JSON。
import type { MonitorFormSectionApi } from '#shared/monitor-form-types'
import { MONITOR_FORM_CONTEXT_KEY, type MonitorFormContext } from '#shared/monitor-form-types'
import { parseCompositeConfig } from '#shared/composite-monitor'
import { fetchAllMonitors } from '~/utils/status-page-picker'

const props = withDefaults(defineProps<{
  modelValue?: string
  form?: Record<string, any>
  loading?: boolean
  mode?: 'create' | 'edit'
  configuredFields?: string[]
}>(), { modelValue: '', form: () => ({}), loading: false, mode: 'create', configuredFields: () => [] })
const emit = defineEmits<{ 'update:modelValue': [value: string]; 'update:field': [key: string, value: unknown] }>()
const f = useMonitorFormFields(() => props.form, (key, value) => emit('update:field', key, value))
const context = inject<MonitorFormContext>(MONITOR_FORM_CONTEXT_KEY) as MonitorFormContext

// P3-D8 組合監控設定（子監控／規則／N 存在外殼的 form.composite*，編輯時由外殼從既有設定還原；切換型別再切回來時保留）
const compositeChildren = computed<number[]>({ get: () => props.form.compositeChildren, set: value => { f.compositeChildren = value } })
const compositeRule = computed<'all' | 'any' | 'atLeast'>({ get: () => props.form.compositeRule, set: value => { f.compositeRule = value } })
const compositeMin = computed<number>({ get: () => props.form.compositeMin, set: value => { f.compositeMin = value } })
const compositeMonitors = ref<Array<{ id: number; name: string; type?: string | null }>>([])
const compositeOptions = computed(() => compositeMonitors.value
  .filter(monitor => monitor.id !== context.initialData?.id && monitor.type !== 'composite')
  .map(monitor => ({ label: monitor.name, value: monitor.id })))
const compositeBody = computed(() => JSON.stringify({ children: compositeChildren.value, rule: compositeRule.value, ...(compositeRule.value === 'atLeast' ? { min: Number(compositeMin.value) } : {}) }))
const compositeError = computed(() => {
  const parsed = parseCompositeConfig(compositeBody.value)
  return parsed.ok ? '' : (parsed as { error: string }).error
})
onMounted(async () => {
  if (compositeMonitors.value.length) return
  try {
    compositeMonitors.value = await fetchAllMonitors(cursor =>
      $fetch<any>('/api/v1/monitors', { query: { limit: 200, ...(cursor ? { cursor } : {}) } })) as any
  } catch {
    compositeMonitors.value = []
  }
})

const api: MonitorFormSectionApi = {
  validate: () => compositeError.value || null, // 錯誤已顯示在區塊內（data-form-error）
  serialize(data: Record<string, unknown>): void {
    data.body = compositeBody.value
  },
}
defineExpose(api)
</script>
