<template>
  <!-- 監控類型下拉：讀 shared/monitor-form-types.ts 的登錄表，用 optgroup 分組 -->
  <CommonAppNativeSelect :model-value="modelValue" :aria-label="$t('Monitor type')" class="select-field" data-testid="monitor-type-select" :disabled="disabled"
    @update:model-value="(value: any) => emit('update:modelValue', String(value))">
    <option v-if="unknownCurrent" :value="modelValue">{{ unknownCurrent }}</option>
    <optgroup v-for="group in groups" :key="group.id" :label="$t(group.labelKey)" :data-group="group.id">
      <option v-for="entry in group.types" :key="entry.id" :value="entry.id">
        {{ isRuntimeSupportedMonitorType(entry.id) ? labelOf(entry) : $t('{label} (unsupported)', { label: labelOf(entry) }) }}
      </option>
    </optgroup>
  </CommonAppNativeSelect>
</template>

<script setup lang="ts">
import { isRuntimeSupportedMonitorType } from '#shared/monitor-types'
import { MONITOR_FORM_GROUPS, MONITOR_FORM_TYPES, monitorFormTypeEntry, type MonitorFormTypeEntry } from '#shared/monitor-form-types'
import { getMonitorTypeMeta } from '~/utils/monitor-type-meta'

const props = withDefaults(defineProps<{ modelValue: string; disabled?: boolean }>(), { disabled: false })
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = (useI18n as any)()

const labelOf = (entry: MonitorFormTypeEntry): string => entry.labelKey ? t(entry.labelKey) : (entry.label || entry.id)
const groups = MONITOR_FORM_GROUPS.map(group => ({ ...group, types: MONITOR_FORM_TYPES.filter(entry => entry.group === group.id) }))
  .filter(group => group.types.length)
/** 編輯不在登錄表的舊型別時（理論上啟動時已轉換），仍顯示它的名稱，不讓下拉變成空白 */
const unknownCurrent = computed(() => {
  if (!props.modelValue || monitorFormTypeEntry(props.modelValue)) return ''
  const label = t(getMonitorTypeMeta(props.modelValue).label)
  return isRuntimeSupportedMonitorType(props.modelValue) ? label : t('{label} (unsupported)', { label })
})
</script>
