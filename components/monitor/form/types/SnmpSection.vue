<template>
  <!-- SNMP Settings -->
  <div class="section-card">
    <h2 class="section-title">{{ $t('SNMP Settings') }}</h2>
    
    <div class="grid gap-4 md:grid-cols-2">
      <div class="form-group md:col-span-2">
        <label class="input-label">{{ $t('Community String') }} <span class="text-red-400">*</span></label>
        <input 
          v-model="f.snmpCommunity" 
          type="password" 
          class="input-field" 
          placeholder="public"
          :disabled="loading"
        />
      </div>

      <div class="form-group md:col-span-2">
        <label class="input-label">{{ $t('OID') }} <span class="text-red-400">*</span></label>
        <input 
          v-model="f.snmpOid" 
          type="text" 
          class="input-field" 
          placeholder="1.3.6.1.4.1.9.6.1.101"
          pattern="^([0-2])((\.0)|(\.[1-9][0-9]*))*$"
          :disabled="loading"
        />
        <p class="text-xs text-gray-400 mt-1">{{ $t('Object Identifier (e.g., 1.3.6.1.4.1.9.6.1.101)') }}</p>
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('SNMP Version') }}</label>
        <CommonAppNativeSelect v-model="f.snmpVersion" class="select-field" :disabled="loading">
          <option value="1">SNMPv1</option>
          <option value="2c">SNMPv2c</option>
        </CommonAppNativeSelect>
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Expected Value') }}</label>
        <input 
          v-model="f.expectedValue" 
          type="text" 
          class="input-field" 
          :placeholder="$t('Optional expected value')"
          :disabled="loading"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// SNMP：community（存在加密欄位 radiusSecret）、OID、版本、預期值。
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
    data.radiusSecret = form.snmpCommunity // Community string uses the sealed secret field
    data.snmpOid = form.snmpOid
    data.snmpVersion = form.snmpVersion
    data.expectedValue = form.expectedValue
  },
}
defineExpose(api)
</script>
