<template>
  <!-- Bruno declarative request -->
  <div class="section-card space-y-3">
    <h2 class="section-title">{{ $t('Bruno request') }}</h2>
    <p class="text-sm text-secondary">{{ $t('Edit the declarative {file} request as raw text or with Bruno-style tabs. Scripts, tests and post-response variables are ignored. Variables use this environment\'s variables/secrets.', { file: '.bru' }) }}</p>
    <BrunoRequestEditor
      ref="editor"
      :model-value="f.body"
      :environment-id="context.environmentId"
      :disabled="loading || !canEdit"
      :trial-result="context.trialResult"
      :trial-loading="context.trialLoading"
      :trial-error="context.trialError"
      @update:model-value="(value: string) => (f.body = value)"
      @send="context.runTrial()"
    />
  </div>
</template>

<script setup lang="ts">
// Bruno 單一請求：.bru 內容存在外殼的 form.body。UI 模式的編輯要先 sync() 序列化回 .bru，送出前由外殼呼叫。
import { MONITOR_FORM_CONTEXT_KEY, type MonitorFormContext, type MonitorFormSectionApi } from '#shared/monitor-form-types'
import BrunoRequestEditor from '../../BrunoRequestEditor.vue'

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
const editor = ref<any>(null)

const api: MonitorFormSectionApi = {
  validate: () => null,
  async sync(): Promise<void> {
    if (editor.value?.sync) await editor.value.sync()
  },
  insertVariable(token: string): void {
    editor.value?.insertVariable?.(token)
  },
  // Bruno monitors keep the declarative .bru request in body even though they have no URL field
  serialize(data: Record<string, unknown>): void {
    data.body = props.form.body
  },
}
defineExpose(api)
</script>
