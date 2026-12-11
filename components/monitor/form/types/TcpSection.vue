<template>
  <div class="section-card space-y-3" data-testid="tcp-settings">
    <p class="text-sm text-secondary">{{ $t('Opens a TCP connection to the host and port and closes it right away. No data is sent. Use Upside Down Mode to alert when a port that should be closed is open.') }}</p>
    <button type="button" class="btn btn-outline" :disabled="context.trialLoading || loading || !canEdit || !f.hostname || !f.port" @click="context.runTrial()">{{ context.trialLoading ? $t('Checking…') : $t('Test connection') }}</button>
    <p v-if="context.trialError" role="alert" class="text-red-400">{{ context.trialError }}</p>
    <p v-if="context.trialResult" data-testid="tcp-trial-result">{{ context.trialResult.status===1 ? $t('Check passed') : $t('Check failed') }} · <CommonCheckCode :code="context.trialResult.code" /> · {{ Math.round(context.trialResult.ping) }} ms</p>
  </div>
</template>

<script setup lang="ts">
// TCP Port：host／port 在外殼的共用欄位；這裡只有說明與「Test connection」試跑。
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
  serialize: () => {},
}
defineExpose(api)
</script>
