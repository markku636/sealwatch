<template>
  <!-- Game Server Settings -->
  <div class="section-card">
    <h2 class="section-title">{{ $t('Game Server Settings') }}</h2>
    
    <div class="form-group">
      <label class="input-label">{{ $t('Game') }} <span class="text-red-400">*</span></label>
      <CommonAppNativeSelect v-model="f.game" class="select-field" :disabled="loading">
        <option v-for="game in gameTypes" :key="game.value" :value="game.value">
          {{ game.label }}
        </option>
      </CommonAppNativeSelect>
    </div>
  </div>
</template>

<script setup lang="ts">
// Game Server（GameDig）：遊戲種類。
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

const gameTypes = [
  { value: 'minecraft', label: 'Minecraft' },
  { value: 'csgo', label: 'CS:GO / CS2' },
  { value: 'tf2', label: 'Team Fortress 2' },
  { value: 'arkse', label: 'ARK: Survival Evolved' },
  { value: 'rust', label: 'Rust' },
  { value: 'valheim', label: 'Valheim' },
  { value: 'terraria', label: 'Terraria' },
  { value: 'garrysmod', label: "Garry's Mod" },
  { value: 'dayz', label: 'DayZ' },
  { value: '7d2d', label: '7 Days to Die' },
]

const api: MonitorFormSectionApi = {
  validate: () => null,
  serialize(data: Record<string, unknown>): void {
    const form = props.form
    data.game = form.game
  },
}
defineExpose(api)
</script>
