<template>
  <!-- Radius Settings -->
  <div class="section-card">
    <h2 class="section-title">{{ $t('Radius Settings') }}</h2>
    
    <div class="grid gap-4 md:grid-cols-2">
      <div class="form-group">
        <label class="input-label">{{ $t('Username') }} <span class="text-red-400">*</span></label>
        <input 
          v-model="f.radiusUsername" 
          type="text" 
          class="input-field" 
          :disabled="loading"
        />
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Password') }} <span class="text-red-400">*</span></label>
        <input 
          v-model="f.radiusPassword" 
          type="password" 
          class="input-field" 
          :disabled="loading"
        />
      </div>

      <div class="form-group md:col-span-2">
        <label class="input-label">{{ $t('Shared Secret') }} <span class="text-red-400">*</span></label>
        <input 
          v-model="f.radiusSecret" 
          type="password" 
          class="input-field" 
          :disabled="loading"
        />
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Called Station ID') }}</label>
        <input 
          v-model="f.radiusCalledStationId" 
          type="text" 
          class="input-field" 
          :disabled="loading"
        />
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Calling Station ID') }}</label>
        <input 
          v-model="f.radiusCallingStationId" 
          type="text" 
          class="input-field" 
          :disabled="loading"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// Radius：帳號、密碼／shared secret、Called／Calling Station ID。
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
    data.radiusUsername = form.radiusUsername
    data.radiusSecret = form.radiusSecret || form.radiusPassword
    data.radiusCalledStationId = form.radiusCalledStationId || undefined
    data.radiusCallingStationId = form.radiusCallingStationId || undefined
  },
}
defineExpose(api)
</script>
