<template>
  <!-- Ping Settings -->
  <div class="section-card">
    <h2 class="section-title">{{ $t('Ping Settings') }}</h2>
    <p class="text-sm text-secondary">{{ $t('Packet count, packet size and numeric output are not executed by the distributed worker in this deployment. Use an external probe if you need them.') }}</p>
  </div>
</template>

<script setup lang="ts">
// Ping：只有說明（封包數、大小等 worker 尚未支援）；host 在外殼的共用欄位。
import type { MonitorFormSectionApi } from '#shared/monitor-form-types'

const props = withDefaults(defineProps<{
  modelValue?: string
  form?: Record<string, any>
  loading?: boolean
  mode?: 'create' | 'edit'
  configuredFields?: string[]
}>(), { modelValue: '', form: () => ({}), loading: false, mode: 'create', configuredFields: () => [] })
const emit = defineEmits<{ 'update:modelValue': [value: string]; 'update:field': [key: string, value: unknown] }>()
const f = useMonitorFormFields(() => props.form, (key, value) => emit('update:field', key, value))

const api: MonitorFormSectionApi = {
  validate: () => null,
  serialize: () => {},
}
defineExpose(api)
</script>
