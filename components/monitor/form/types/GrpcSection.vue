<template>
  <div class="section-card space-y-3" data-testid="grpc-settings">
    <h2 class="section-title">{{ $t('gRPC health') }}</h2>
    <p class="text-sm text-secondary">{{ $t('Calls the standard grpc.health.v1.Health/Check method on the host and port. UP when the service reports SERVING. No .proto file is needed.') }}</p>
    <div class="form-group">
      <label class="input-label" for="grpc-service">{{ $t('Service name (optional)') }}</label>
      <input id="grpc-service" v-model="f.grpcServiceName" type="text" maxlength="200" class="input-field" placeholder="my.package.MyService" :disabled="loading" data-testid="grpc-service" />
      <p class="text-xs text-secondary mt-1">{{ $t('Leave empty to check the overall server health.') }}</p>
    </div>
    <label class="flex items-center gap-2 cursor-pointer">
      <input v-model="f.grpcEnableTls" type="checkbox" class="checkbox" :disabled="loading" data-testid="grpc-tls" />
      <span class="text-gray-700 dark:text-gray-300">{{ $t('Use TLS') }}</span>
    </label>
    <label v-if="f.grpcEnableTls" class="flex items-center gap-2 cursor-pointer">
      <input v-model="f.ignoreTls" type="checkbox" class="checkbox" :disabled="loading" />
      <span class="text-gray-700 dark:text-gray-300">{{ $t('Ignore TLS/SSL Certificate') }}</span>
    </label>
    <button type="button" class="btn btn-outline" :disabled="context.trialLoading || loading || !canEdit || !f.hostname || !f.port" data-testid="grpc-trial" @click="context.runTrial()">{{ context.trialLoading ? $t('Checking…') : $t('Test connection') }}</button>
    <p v-if="context.trialError" role="alert" class="text-red-400">{{ context.trialError }}</p>
    <p v-if="context.trialResult" data-testid="grpc-trial-result">{{ context.trialResult.status===1 ? $t('Check passed') : $t('Check failed') }} · <CommonCheckCode :code="context.trialResult.code" /> · {{ Math.round(context.trialResult.ping) }} ms</p>
  </div>
</template>

<script setup lang="ts">
// gRPC health（grpc.health.v1.Health/Check）：服務名稱、TLS 與「Test connection」試跑。
import { MONITOR_FORM_CONTEXT_KEY, type MonitorFormContext, type MonitorFormSectionApi } from '#shared/monitor-form-types'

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
const { canEdit } = useWorkspace()

const api: MonitorFormSectionApi = {
  validate: () => null,
  serialize(data: Record<string, unknown>): void {
    const form = props.form
    data.grpcServiceName = form.grpcServiceName.trim() || null
    data.grpcEnableTls = form.grpcEnableTls === true
    data.ignoreTls = form.grpcEnableTls === true && form.ignoreTls === true
  },
}
defineExpose(api)
</script>
