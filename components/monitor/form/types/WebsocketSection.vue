<template>
  <div class="section-card space-y-3" data-testid="websocket-settings">
    <h2 class="section-title">{{ $t('WebSocket') }}</h2>
    <p class="text-sm text-secondary">{{ $t('Connects to the ws:// or wss:// URL and completes the WebSocket handshake. Optionally sends a text message and waits for a reply that contains the expected text.') }}</p>
    <div class="grid gap-4 md:grid-cols-2">
      <div class="form-group">
        <label class="input-label" for="ws-message">{{ $t('Message to send (optional)') }}</label>
        <textarea id="ws-message" v-model="f.body" rows="3" maxlength="4096" class="input-field font-mono text-xs" :placeholder="configuredFields.includes('body') ? $t('Configured — leave blank to keep') : '{&quot;type&quot;:&quot;ping&quot;}'" :disabled="loading" data-testid="ws-message"></textarea>
      </div>
      <div class="form-group">
        <label class="input-label" for="ws-expect">{{ $t('Reply must contain (optional)') }}</label>
        <input id="ws-expect" v-model="f.keyword" type="text" maxlength="500" class="input-field" placeholder="pong" :disabled="loading" data-testid="ws-expect" />
        <p class="text-xs text-secondary mt-1">{{ $t('Without a message, waits for the server to push a matching message.') }}</p>
      </div>
    </div>
    <label class="flex items-center gap-2 cursor-pointer">
      <input v-model="f.ignoreTls" type="checkbox" class="checkbox" :disabled="loading" />
      <span class="text-gray-700 dark:text-gray-300">{{ $t('Ignore TLS/SSL Certificate') }}</span>
    </label>
    <button type="button" class="btn btn-outline" :disabled="context.trialLoading || loading || !canEdit || (!f.url && !configuredFields.includes('url'))" data-testid="ws-trial" @click="context.runTrial()">{{ context.trialLoading ? $t('Checking…') : $t('Test connection') }}</button>
    <p v-if="context.trialError" role="alert" class="text-red-400">{{ context.trialError }}</p>
    <p v-if="context.trialResult" data-testid="ws-trial-result">{{ context.trialResult.status===1 ? $t('Check passed') : $t('Check failed') }} · <CommonCheckCode :code="context.trialResult.code" /> · {{ Math.round(context.trialResult.ping) }} ms</p>
  </div>
</template>

<script setup lang="ts">
// WebSocket：要送的訊息、回覆需包含的文字、忽略 TLS 與「Test connection」試跑。URL 在外殼的共用欄位。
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
    // body 是連上後要送的文字（空白＝只做握手）。body 是加密欄位：編輯時空白＝保留原值（外殼的 secretFieldNames 會刪掉空字串），要清除用「Clear configured body」
    data.body = form.body
  },
}
defineExpose(api)
</script>
