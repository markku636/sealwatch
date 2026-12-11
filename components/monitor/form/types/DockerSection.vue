<template>
  <!-- Docker Settings -->
  <div class="section-card">
    <h2 class="section-title">{{ $t('Docker Settings') }}</h2>
    
    <div class="grid gap-4 md:grid-cols-2">
      <div class="form-group md:col-span-2">
        <label class="input-label">{{ $t('Container Name/ID') }} <span class="text-red-400">*</span></label>
        <input 
          v-model="f.dockerContainer" 
          type="text" 
          class="input-field" 
          placeholder="my-container"
          :disabled="loading"
        />
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Docker Host') }}</label>
        <input 
          v-model="f.dockerHost" 
          type="text" 
          class="input-field" 
          placeholder="/var/run/docker.sock"
          :disabled="loading"
        />
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Connection Type') }}</label>
        <CommonAppNativeSelect v-model="f.dockerDaemon" class="select-field" :disabled="loading">
          <option value="socket">{{ $t('Socket') }}</option>
          <option value="tcp">TCP</option>
          <option value="tls">TCP + TLS</option>
        </CommonAppNativeSelect>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// Docker Container：容器名稱、Docker host 與連線類型。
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
    data.dockerContainer = form.dockerContainer
    data.dockerHost = form.dockerHost
    data.dockerDaemon = form.dockerDaemon
  },
}
defineExpose(api)
</script>
