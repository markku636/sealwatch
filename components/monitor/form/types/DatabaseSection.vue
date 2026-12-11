<template>
  <!-- Database Settings -->
  <div class="section-card">
    <h2 class="section-title">{{ $t('Database Settings') }}</h2>
    
    <div class="grid gap-4">
      <div class="form-group">
        <label class="input-label">{{ $t('Connection String') }} <span class="text-red-400">*</span></label>
        <input 
          v-model="f.databaseConnectionString" 
          type="text" 
          class="input-field" 
          :placeholder="databasePlaceholder"
          :disabled="loading"
        />
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Query (optional)') }}</label>
        <textarea 
          v-model="f.databaseQuery" 
          class="input-field" 
          rows="3" 
          placeholder="SELECT 1"
          :disabled="loading"
        ></textarea>
        <p class="text-xs text-gray-500 mt-1">{{ $t('Optional query to execute for health check') }}</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// 資料庫群（MongoDB、MySQL/MariaDB、PostgreSQL、SQL Server、Redis）：連線字串與可選的健康檢查查詢。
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

const databasePlaceholder = computed(() => {
  switch (props.form.type) {
    case 'mongodb': return 'mongodb://user:pass@localhost:27017/db'
    case 'mysql': return 'mysql://user:pass@localhost:3306/db'
    case 'postgres': return 'postgresql://user:pass@localhost:5432/db'
    case 'sqlserver': return 'Server=localhost;Database=db;User Id=user;Password=pass;'
    case 'redis': return 'redis://user:pass@localhost:6379'
    default: return ''
  }
})

const api: MonitorFormSectionApi = {
  validate: () => null,
  serialize(data: Record<string, unknown>): void {
    const form = props.form
    data.databaseConnectionString = form.databaseConnectionString
    data.databaseQuery = form.databaseQuery || undefined
  },
}
defineExpose(api)
</script>
