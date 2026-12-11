<template>
  <!-- DNS Settings -->
  <div class="section-card">
    <h2 class="section-title">{{ $t('DNS Settings') }}</h2>
    
    <div class="grid gap-4 md:grid-cols-2">
      <div class="form-group">
        <label class="input-label" for="dns-resolver">{{ $t('DNS Server') }}</label>
        <input 
          id="dns-resolver"
          v-model="f.dnsResolveServer" 
          type="text" 
          class="input-field" 
          placeholder="1.1.1.1"
          :disabled="loading"
        />
        <p class="text-xs text-secondary mt-1">{{ $t('IP address of the resolver. Leave empty to use the system resolver.') }}</p>
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('DNS Server Port') }}</label>
        <input 
          v-model.number="f.dnsPort" 
          type="number" 
          class="input-field" 
          placeholder="53"
          min="1"
          max="65535"
          :disabled="loading"
        />
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Record Type') }}</label>
        <CommonAppNativeSelect v-model="f.dnsResolveType" class="select-field" :disabled="loading">
          <option value="A">A</option>
          <option value="AAAA">AAAA</option>
          <option value="CAA">CAA</option>
          <option value="CNAME">CNAME</option>
          <option value="MX">MX</option>
          <option value="NS">NS</option>
          <option value="PTR">PTR</option>
          <option value="SOA">SOA</option>
          <option value="SRV">SRV</option>
          <option value="TXT">TXT</option>
        </CommonAppNativeSelect>
      </div>

      <div class="form-group">
        <label class="input-label" for="dns-expected">{{ $t('Expected values') }}</label>
        <input id="dns-expected" v-model="f.expectedValue" type="text" class="input-field" placeholder="93.184.216.34, 93.184.216.35" :disabled="loading" data-testid="dns-expected" />
        <p class="text-xs text-secondary mt-1">{{ $t('Optional, comma-separated. Every value must match a record (or a field of it, such as the MX host). Case and a trailing dot are ignored.') }}</p>
      </div>
    </div>
    <div class="mt-4 space-y-2" data-testid="dns-settings">
      <button type="button" class="btn btn-outline" :disabled="context.trialLoading || loading || !canEdit || !f.hostname" @click="context.runTrial()">{{ context.trialLoading ? $t('Checking…') : $t('Test lookup') }}</button>
      <p v-if="context.trialError" role="alert" class="text-red-400">{{ context.trialError }}</p>
      <p v-if="context.trialResult" data-testid="dns-trial-result">{{ context.trialResult.status===1 ? $t('Check passed') : $t('Check failed') }} · <CommonCheckCode :code="context.trialResult.code" /> · {{ Math.round(context.trialResult.ping) }} ms</p>
    </div>
  </div>
</template>

<script setup lang="ts">
// DNS：解析器、埠、記錄類型、預期值與「Test lookup」試跑。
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
    data.dnsResolver = form.dnsResolveServer.trim() || null
    data.port = form.dnsPort
    data.dnsRecordType = form.dnsResolveType
    data.expectedValue = form.expectedValue.trim() || null
  },
}
defineExpose(api)
</script>
