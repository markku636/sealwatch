<template>
  <!-- Kafka Settings -->
  <div class="section-card">
    <h2 class="section-title">{{ $t('Kafka Settings') }}</h2>
    
    <div class="grid gap-4 md:grid-cols-2">
      <div class="form-group md:col-span-2">
        <label class="input-label">{{ $t('Topic') }}</label>
        <input 
          v-model="f.kafkaTopic" 
          type="text" 
          class="input-field" 
          placeholder="my-topic"
          :disabled="loading"
        />
      </div>

      <div class="form-group md:col-span-2">
        <label class="input-label">{{ $t('SASL Mechanism') }}</label>
        <CommonAppNativeSelect v-model="f.kafkaSaslMechanism" class="select-field" :disabled="loading">
          <option value="">{{ $t('None') }}</option>
          <option value="plain">PLAIN</option>
          <option value="scram-sha-256">SCRAM-SHA-256</option>
          <option value="scram-sha-512">SCRAM-SHA-512</option>
        </CommonAppNativeSelect>
      </div>

      <template v-if="f.kafkaSaslMechanism">
        <div class="form-group">
          <label class="input-label">{{ $t('Username') }}</label>
          <input v-model="f.kafkaUsername" type="text" class="input-field" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Password') }}</label>
          <input v-model="f.kafkaPassword" type="password" class="input-field" :disabled="loading" />
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
// Kafka Producer：topic 與 SASL 帳密。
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
    data.kafkaTopic = form.kafkaTopic || undefined
    data.kafkaSaslMechanism = form.kafkaSaslMechanism || undefined
    data.kafkaUsername = form.kafkaUsername || undefined
    data.kafkaPassword = form.kafkaPassword || undefined
  },
}
defineExpose(api)
</script>
