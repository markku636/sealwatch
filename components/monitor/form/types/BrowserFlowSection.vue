<template>
  <!-- 進階設定 JSON（browser-flow：宣告式步驟） -->
  <AdvancedConfigJson :model-value="f.body" v-model:error="advancedConfigError" type="browser-flow" :loading="loading" @update:model-value="(value: string) => (f.body = value)" />
</template>

<script setup lang="ts">
// browser-flow：設定只有進階 JSON（steps）；startUrl 取自外殼的 URL 欄。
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
    // browser-flow's schema is .strict() and only accepts startUrl; a stray `url` key is rejected as CONFIG_ERROR.
    // Keep a startUrl already stored in the config when no URL is entered.
    data.body = JSON.stringify(props.form.url ? { ...config, startUrl: props.form.url } : config)
  },
}
defineExpose(api)
</script>
