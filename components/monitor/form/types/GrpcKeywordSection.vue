<template>
  <!-- gRPC Settings -->
  <div class="section-card">
    <h2 class="section-title">{{ $t('gRPC Settings') }}</h2>
    
    <div class="grid gap-4 md:grid-cols-2">
      <div class="form-group md:col-span-2">
        <label class="input-label">{{ $t('gRPC URL') }} <span class="text-red-400">*</span></label>
        <input 
          v-model="f.grpcUrl" 
          type="text" 
          class="input-field" 
          placeholder="localhost:50051"
          :disabled="loading"
        />
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Service Name') }} <span class="text-red-400">*</span></label>
        <input 
          v-model="f.grpcServiceName" 
          type="text" 
          class="input-field" 
          placeholder="mypackage.MyService"
          :disabled="loading"
        />
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Method') }} <span class="text-red-400">*</span></label>
        <input 
          v-model="f.grpcMethod" 
          type="text" 
          class="input-field" 
          placeholder="HealthCheck"
          :disabled="loading"
        />
      </div>

      <div class="form-group md:col-span-2">
        <label class="input-label">{{ $t('Proto Definition') }}</label>
        <textarea 
          v-model="f.grpcProtoContent" 
          class="input-field" 
          rows="6" 
          :placeholder="$t('Paste your .proto file content here')"
          :disabled="loading"
        ></textarea>
      </div>

      <div class="form-group md:col-span-2">
        <label class="input-label">{{ $t('Request Body (JSON)') }}</label>
        <textarea 
          v-model="f.grpcBody" 
          class="input-field" 
          rows="3" 
          placeholder='{"key": "value"}'
          :disabled="loading"
        ></textarea>
      </div>
    </div>

    <div class="mt-4">
      <label class="flex items-center gap-2 cursor-pointer">
        <input 
          v-model="f.grpcEnableTls" 
          type="checkbox" 
          class="checkbox"
          :disabled="loading"
        />
        <span class="text-gray-700 dark:text-gray-300">{{ $t('Enable TLS') }}</span>
      </label>
    </div>
  </div>
</template>

<script setup lang="ts">
// gRPC(s) - Keyword：URL、服務、方法、proto、請求內容與 TLS。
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
    data.grpcUrl = form.grpcUrl
    data.grpcServiceName = form.grpcServiceName
    data.grpcMethod = form.grpcMethod
    data.grpcProtoContent = form.grpcProtoContent || undefined
    data.grpcBody = form.grpcBody || undefined
    data.grpcEnableTls = form.grpcEnableTls
    data.keyword = form.keyword || null
    data.invertKeyword = form.invertKeyword
  },
}
defineExpose(api)
</script>
