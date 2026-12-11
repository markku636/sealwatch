<template>
  <div class="space-y-6">
    <!-- 進階設定 JSON：兩站比較只用來調 checks／keyword／expectedStatus -->
    <AdvancedConfigJson :model-value="f.body" v-model:error="advancedConfigError" type="site-compare" :loading="loading" @update:model-value="(value: string) => (f.body = value)" />

    <div class="section-card space-y-3">
      <h2 class="section-title">{{ $t('Compare two sites') }}</h2>
      <p class="text-sm text-secondary">{{ $t('The URL field above is Site A. Enter Site B below; both are scored on every check.') }}</p>
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Site B URL') }} <span class="text-red-400">*</span></label>
          <input v-model="f.compareUrlB" :aria-label="$t('Site B URL')" type="text" class="input-field" placeholder="https://other.example.com" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Minimum score (0–100)') }}</label>
          <input v-model.number="f.compareMinScore" :aria-label="$t('Minimum score (0-100)')" type="number" min="0" max="100" class="input-field" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Alert when') }}</label>
          <CommonAppNativeSelect v-model="f.compareMode" :aria-label="$t('Alert when')" class="select-field" data-testid="compare-mode" :disabled="loading">
            <option value="both">{{ $t('Either site drops below the minimum score') }}</option>
            <option value="lead">{{ $t('Site A falls behind Site B (competitor benchmark)') }}</option>
          </CommonAppNativeSelect>
        </div>
        <div v-if="f.compareMode === 'lead'" class="form-group">
          <label class="input-label">{{ $t('Allowed gap (points)') }}</label>
          <input v-model.number="f.compareLeadMargin" :aria-label="$t('Allowed gap (points)')" type="number" min="0" max="50" class="input-field" data-testid="compare-lead-margin" :disabled="loading" />
        </div>
      </div>
      <p role="status" class="text-sm">{{ f.compareMode === 'lead'
        ? $t('UP while Site A meets the minimum score and is not more than the allowed gap behind Site B. Site B scoring low never turns this monitor red.')
        : $t('Both sites must reach the minimum score for the monitor to be UP; content differences are recorded only.') }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
// 兩站比較：Site A 是外殼的 URL 欄；Site B／最低分數／模式／允許差距存在外殼的 form.compare*（切換型別再切回來時保留），
// 送出時組成 strict schema 的 body。
import type { MonitorFormSectionApi } from '#shared/monitor-form-types'
import AdvancedConfigJson from './AdvancedConfigJson.vue'

const props = withDefaults(defineProps<{
  modelValue?: string
  form?: Record<string, any>
  loading?: boolean
  mode?: 'create' | 'edit'
  configuredFields?: string[]
}>(), { modelValue: '', form: () => ({}), loading: false, mode: 'create', configuredFields: () => [] })
const emit = defineEmits<{ 'update:modelValue': [value: string]; 'update:field': [key: string, value: unknown] }>()
const f = useMonitorFormFields(() => props.form, (key, value) => emit('update:field', key, value))
const { t } = (useI18n as any)()
const advancedConfigError = ref('')

const api: MonitorFormSectionApi = {
  validate(): string | null {
    const { error } = parseAdvancedConfigBody(props.form.body, t)
    advancedConfigError.value = error
    return error || null
  },
  serialize(data: Record<string, unknown>): void {
    const { config } = parseAdvancedConfigBody(props.form.body, t)
    if (!config) return
    // site-compare's strict schema accepts only urlA/urlB/minScore plus the optional scoring tweaks; drop any stray editor keys.
    const { checks, keyword, expectedStatus } = config
    data.body = JSON.stringify({
      urlA: props.form.url,
      urlB: props.form.compareUrlB,
      minScore: Number(props.form.compareMinScore),
      ...(props.form.compareMode === 'lead' ? { mode: 'lead', leadMargin: Math.max(0, Math.min(50, Math.round(Number(props.form.compareLeadMargin) || 0))) } : {}),
      ...(checks !== undefined ? { checks } : {}),
      ...(keyword !== undefined ? { keyword } : {}),
      ...(expectedStatus !== undefined ? { expectedStatus } : {}),
    })
  },
}
defineExpose(api)
</script>
