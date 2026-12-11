<template>
  <div class="section-card space-y-4" data-testid="bruno-suite-settings">
    <div class="space-y-1">
      <h2 class="text-lg font-semibold text-primary">{{ $t('Bruno suite (multi-step)') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Runs these collections in order on every check. If any collection fails, this monitor is DOWN.') }}</p>
    </div>

    <div v-if="loadingSuites" class="text-sm text-secondary">{{ $t('Loading collections…') }}</div>
    <p v-else-if="loadError" role="alert" class="text-sm text-red-500">{{ loadError }}</p>

    <ol v-if="selected.length" class="space-y-2" data-testid="bruno-suite-list">
      <li v-for="(row, index) in selected" :key="row.id" class="flex flex-wrap items-center gap-2 rounded-lg border border-gray-300 dark:border-gray-700 px-3 py-2" data-testid="bruno-suite-row" :data-suite-id="row.id">
        <span class="w-5 text-sm font-semibold text-secondary">{{ index + 1 }}</span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium text-primary">{{ row.name }}</p>
          <p class="text-xs text-secondary">
            <template v-if="row.missing">{{ $t('Collection not found in this environment') }}</template>
            <template v-else>{{ $t('{count} steps · timeout {seconds} s', { count: row.steps, seconds: row.timeoutSec }) }}</template>
          </p>
        </div>
        <button type="button" class="btn btn-outline btn-sm" :disabled="loading || index === 0" :aria-label="$t('Move {name} up', { name: row.name })" data-testid="bruno-suite-move-up" @click="move(index, -1)">↑</button>
        <button type="button" class="btn btn-outline btn-sm" :disabled="loading || index === selected.length - 1" :aria-label="$t('Move {name} down', { name: row.name })" data-testid="bruno-suite-move-down" @click="move(index, 1)">↓</button>
        <NuxtLink v-if="!row.missing" :to="`/bruno-tests/${row.id}`" target="_blank" class="btn btn-outline btn-sm" data-testid="bruno-suite-edit">{{ $t('Edit steps') }}</NuxtLink>
        <button type="button" class="btn btn-outline btn-sm" :disabled="loading" :aria-label="$t('Remove {name}', { name: row.name })" data-testid="bruno-suite-remove" @click="remove(index)">{{ $t('Remove') }}</button>
      </li>
    </ol>
    <p v-else-if="!loadingSuites" class="text-sm text-secondary" data-testid="bruno-suite-empty">{{ $t('No collections yet. Add an existing collection or import a new one.') }}</p>

    <div class="flex flex-wrap items-end gap-2">
      <div class="form-group min-w-[14rem] flex-1">
        <label class="input-label" for="bruno-suite-add">{{ $t('Add existing collection') }}</label>
        <CommonAppNativeSelect id="bruno-suite-add" v-model="pick" class="input-field" :disabled="loading || atLimit || !available.length" data-testid="bruno-suite-add-select">
          <option value="">{{ available.length ? $t('Choose a collection') : $t('No unattached collections in this environment') }}</option>
          <option v-for="row in available" :key="row.id" :value="String(row.id)">{{ row.name }} · {{ $t('{count} steps', { count: row.steps }) }}</option>
        </CommonAppNativeSelect>
      </div>
      <button type="button" class="btn btn-outline" :disabled="loading || atLimit || !pick" data-testid="bruno-suite-add" @click="add">{{ $t('Add') }}</button>
      <NuxtLink to="/bruno-tests/new" target="_blank" class="btn btn-outline" data-testid="bruno-suite-import">{{ $t('Import collection') }}</NuxtLink>
      <button type="button" class="btn btn-outline btn-sm" :disabled="loadingSuites" data-testid="bruno-suite-refresh" @click="loadSuites">{{ $t('Refresh list') }}</button>
    </div>
    <p class="text-xs text-secondary">{{ $t('A collection belongs to one monitor. Imported collections appear here after you refresh the list. Up to {max} collections.', { max: MAX_BRUNO_SUITE_COLLECTIONS }) }}</p>
    <p v-if="overBudget" class="text-xs text-amber-600 dark:text-amber-400" data-testid="bruno-suite-budget-hint">
      {{ $t('The collection timeouts add up to {total} s, more than the {budget} s a single check may take. Collections that do not fit are reported as timed out.', { total: timeoutTotal, budget: DEFAULT_BRUNO_SUITE_TIMEOUT }) }}
    </p>

    <fieldset class="space-y-1" data-testid="bruno-suite-on-failure">
      <legend class="text-sm font-medium text-toned">{{ $t('When a collection fails') }}</legend>
      <div class="flex flex-wrap gap-x-6 gap-y-1">
        <label class="flex items-center gap-2 text-sm text-toned">
          <input type="radio" name="bruno-suite-on-failure" value="continue" :checked="config.onFailure === 'continue'" :disabled="loading" data-testid="bruno-suite-on-failure-continue" @change="setOnFailure('continue')" />
          {{ $t('Keep running the remaining collections') }}
        </label>
        <label class="flex items-center gap-2 text-sm text-toned">
          <input type="radio" name="bruno-suite-on-failure" value="stop" :checked="config.onFailure === 'stop'" :disabled="loading" data-testid="bruno-suite-on-failure-stop" @change="setOnFailure('stop')" />
          {{ $t('Stop at the first failed collection') }}
        </label>
      </div>
    </fieldset>

    <p v-if="shownError" role="alert" data-form-error class="text-sm text-red-500" data-testid="bruno-suite-error">{{ shownError }}</p>
  </div>
</template>

<script setup lang="ts">
// bruno-suite 監控的表單區塊（計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md §3.2，P1 版）：
// 從同環境的既有 collection 選、上下排序、設 collection 之間的失敗策略；「匯入 collection」先開新分頁到 /bruno-tests/new。
// 介面與其他型別區塊相同（shared/monitor-form-types.ts 的 MonitorFormSectionProps／MonitorFormSectionApi）。
import {
  DEFAULT_BRUNO_SUITE_TIMEOUT, MAX_BRUNO_SUITE_COLLECTIONS, buildBrunoSuiteBody, parseBrunoSuiteConfig,
  type BrunoSuiteConfig, type BrunoSuiteOnFailure,
} from '#shared/bruno-suite-monitor'

interface SuiteOption { id: number; name: string; steps: number; timeoutSec: number; monitorId: number | null }
interface SelectedSuite extends SuiteOption { missing?: boolean }

const props = withDefaults(defineProps<{
  modelValue: string
  loading?: boolean
  mode?: 'create' | 'edit'
  configuredFields?: string[]
}>(), { loading: false, mode: 'create', configuredFields: () => [] })
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = (useI18n as any)()

const suites = ref<SuiteOption[]>([])
const loadingSuites = ref(false)
const loadError = ref('')
const pick = ref('')
const touched = ref(false)

const config = computed<BrunoSuiteConfig>(() => {
  const parsed = parseBrunoSuiteConfig(props.modelValue, { allowEmpty: true })
  return parsed.ok ? parsed.config : { version: 1, suiteIds: [], onFailure: 'continue' }
})
const byId = computed(() => new Map(suites.value.map(row => [row.id, row])))
const selected = computed<SelectedSuite[]>(() => config.value.suiteIds.map(id => byId.value.get(id)
  ?? { id, name: `#${id}`, steps: 0, timeoutSec: 0, monitorId: null, missing: !loadingSuites.value }))
// 可加入：同環境、沒有掛在任何監控（掛在這個監控的已經在清單裡）
const available = computed(() => suites.value.filter(row => row.monitorId === null && !config.value.suiteIds.includes(row.id)))
const atLimit = computed(() => config.value.suiteIds.length >= MAX_BRUNO_SUITE_COLLECTIONS)
const timeoutTotal = computed(() => selected.value.reduce((sum, row) => sum + (Number(row.timeoutSec) || 0), 0))
const overBudget = computed(() => timeoutTotal.value > DEFAULT_BRUNO_SUITE_TIMEOUT)

const validationError = computed(() => {
  if (!config.value.suiteIds.length) return t('Pick at least one collection')
  if (config.value.suiteIds.length > MAX_BRUNO_SUITE_COLLECTIONS) return t('At most {max} collections per monitor', { max: MAX_BRUNO_SUITE_COLLECTIONS })
  return ''
})
const shownError = computed(() => touched.value ? validationError.value : '')

function write(next: Partial<BrunoSuiteConfig>): void {
  emit('update:modelValue', buildBrunoSuiteBody({ ...config.value, ...next }))
}
function add(): void {
  const id = Number(pick.value)
  if (!Number.isSafeInteger(id) || id <= 0 || atLimit.value || config.value.suiteIds.includes(id)) return
  write({ suiteIds: [...config.value.suiteIds, id] })
  pick.value = ''
}
function remove(index: number): void {
  write({ suiteIds: config.value.suiteIds.filter((_, position) => position !== index) })
}
function move(index: number, delta: -1 | 1): void {
  const ids = [...config.value.suiteIds]
  const target = index + delta
  if (target < 0 || target >= ids.length) return
  ;[ids[index], ids[target]] = [ids[target]!, ids[index]!]
  write({ suiteIds: ids })
}
function setOnFailure(value: BrunoSuiteOnFailure): void {
  write({ onFailure: value })
}

async function loadSuites(): Promise<void> {
  loadingSuites.value = true
  loadError.value = ''
  try {
    const response = await $fetch<{ data: SuiteOption[] }>('/api/v1/bruno/tests')
    suites.value = (response.data || []).map(row => ({ id: Number(row.id), name: String(row.name), steps: Number(row.steps) || 0,
      timeoutSec: Number(row.timeoutSec) || 0, monitorId: row.monitorId ?? null }))
  } catch {
    loadError.value = t('Unable to load Bruno collections')
  } finally {
    loadingSuites.value = false
  }
}
onMounted(loadSuites)

function validate(): string | null {
  touched.value = true
  return validationError.value || null
}
/** 送出時的 body 一律由目前的設定重組（正規化 version／onFailure） */
function serialize(data: Record<string, unknown>): void {
  data.body = buildBrunoSuiteBody(config.value)
}

defineExpose({ validate, serialize })
</script>
