<template>
  <!-- MQTT Settings -->
  <div class="section-card">
    <h2 class="section-title">{{ $t('MQTT Settings') }}</h2>
    
    <div class="grid gap-4 md:grid-cols-2">
      <div class="form-group md:col-span-2">
        <label class="input-label">{{ $t('Topic') }}</label>
        <input 
          v-model="f.mqttTopic" 
          type="text" 
          class="input-field" 
          placeholder="my/topic"
          :disabled="loading"
        />
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Username') }}</label>
        <input 
          v-model="f.mqttUsername" 
          type="text" 
          class="input-field"
          :disabled="loading"
        />
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Password') }}</label>
        <input 
          v-model="f.mqttPassword" 
          type="password" 
          class="input-field"
          :disabled="loading"
        />
      </div>

      <div class="form-group md:col-span-2">
        <label class="input-label">{{ $t('Success Message') }}</label>
        <input 
          v-model="f.mqttSuccessMessage" 
          type="text" 
          class="input-field" 
          :placeholder="$t('Expected message content')"
          :disabled="loading"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// MQTT：topic、帳密與預期訊息。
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
  serialize(data: Record<string, unknown>): void {
    const form = props.form
    data.mqttTopic = form.mqttTopic || undefined
    data.mqttUsername = form.mqttUsername || undefined
    data.mqttPassword = form.mqttPassword || undefined
    data.mqttSuccessMessage = form.mqttSuccessMessage || undefined
  },
}
defineExpose(api)
</script>
