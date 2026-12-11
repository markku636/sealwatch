<template>
  <div class="section-card space-y-4" data-testid="bruno-suite-settings">
    <div class="space-y-1">
      <h2 class="text-lg font-semibold text-primary">{{ $t('Bruno suite (multi-step)') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Runs these collections in order on every check. If any collection fails, this monitor is DOWN.') }}</p>
    </div>

    <div v-if="loadingSuites" class="text-sm text-secondary">{{ $t('Loading collections…') }}</div>
    <p v-else-if="loadError" role="alert" class="text-sm text-red-500">{{ loadError }}</p>

    <ol v-if="selected.length" class="space-y-2" data-testid="bruno-suite-list" :aria-label="$t('Collections in run order')">
      <li
        v-for="(row, index) in selected" :key="row.id"
        class="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 transition-colors"
        :class="dropIndex === index && dragIndex !== null && dragIndex !== index ? 'border-[var(--uk-primary)] bg-gray-50 dark:bg-gray-800/60' : 'border-gray-300 dark:border-gray-700'"
        data-testid="bruno-suite-row" :data-suite-id="row.id"
        :draggable="!loading" @dragstart="onDragStart(index, $event)" @dragover.prevent="onDragOver(index)" @drop.prevent="onDrop(index)" @dragend="onDragEnd"
      >
        <!-- 拖曳把手；鍵盤用方向鍵上下移（也有 ↑／↓ 按鈕） -->
        <button
          type="button" class="cursor-grab rounded px-1 text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--uk-primary)]"
          :disabled="loading" :aria-label="$t('Reorder {name}: use the arrow keys', { name: row.name })" data-testid="bruno-suite-drag-handle"
          @keydown.up.prevent="moveByKey(index, -1)" @keydown.down.prevent="moveByKey(index, 1)"
        >
          <UIcon name="i-heroicons-bars-3" class="w-4 h-4" aria-hidden="true" />
        </button>
        <span class="w-5 text-sm font-semibold text-secondary">{{ index + 1 }}</span>
        <div class="min-w-0 flex-1 basis-48">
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
    <div v-else-if="!loadingSuites" class="space-y-2" data-testid="bruno-suite-empty">
      <p class="text-sm text-secondary">{{ $t('No collections yet. Add an existing collection or import a new one.') }}</p>
      <button type="button" class="btn btn-outline btn-sm" :disabled="loading || creatingExample" data-testid="bruno-suite-example" @click="addExample">
        {{ creatingExample ? $t('btCreating') : $t('Try an example collection') }}
      </button>
    </div>
    <p class="sr-only" aria-live="polite">{{ liveMessage }}</p>

    <div class="flex flex-wrap items-end gap-2">
      <div class="form-group min-w-[14rem] flex-1">
        <label class="input-label" for="bruno-suite-add">{{ $t('Add existing collection') }}</label>
        <CommonAppNativeSelect id="bruno-suite-add" v-model="pick" class="input-field" :disabled="loading || atLimit || !available.length" data-testid="bruno-suite-add-select">
          <option value="">{{ available.length ? $t('Choose a collection') : $t('No unattached collections in this environment') }}</option>
          <option v-for="row in available" :key="row.id" :value="String(row.id)">{{ row.name }} · {{ $t('{count} steps', { count: row.steps }) }}</option>
        </CommonAppNativeSelect>
      </div>
      <button type="button" class="btn btn-outline" :disabled="loading || atLimit || !pick" data-testid="bruno-suite-add" @click="add">{{ $t('Add') }}</button>
      <button type="button" class="btn btn-outline" :disabled="loading || atLimit" data-testid="bruno-suite-import" @click="openImport">{{ $t('Import collection') }}</button>
      <button type="button" class="btn btn-outline btn-sm" :disabled="loadingSuites" data-testid="bruno-suite-refresh" @click="loadSuites">{{ $t('Refresh list') }}</button>
    </div>
    <p class="text-xs text-secondary">{{ $t('A collection belongs to one monitor. Up to {max} collections, run in the order shown; drag a row or use the arrows to reorder.', { max: MAX_BRUNO_SUITE_COLLECTIONS }) }}</p>
    <p v-if="selected.length" class="text-xs" :class="overBudget ? 'text-amber-600 dark:text-amber-400' : 'text-secondary'" :data-testid="overBudget ? 'bruno-suite-budget-hint' : 'bruno-suite-budget'">
      <template v-if="overBudget">{{ $t('The collection timeouts add up to {total} s, more than the {budget} s a single check may take. Collections that do not fit are reported as timed out.', { total: timeoutTotal, budget: checkBudget }) }}</template>
      <template v-else>{{ $t('Collection timeouts add up to {total} s; one check may take up to {budget} s.', { total: timeoutTotal, budget: checkBudget }) }}</template>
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

    <!-- 匯入 collection：與 /bruno-tests/new 同一個面板；建立後加到清單尾端，監控存檔時才掛上 -->
    <UModal v-model:open="importOpen" :title="$t('Import collection')" :description="$t('The new collection is added to the end of the list and attached when you save the monitor.')" :ui="{ content: 'sm:max-w-3xl' }">
      <template #body>
        <div data-testid="bruno-suite-import-dialog">
          <SuiteImportPanel ref="importPanel" :allow-run="false" :create-label="$t('Import and add')" @created="onImported" />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
// bruno-suite 監控的表單區塊（計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md §3.2）：
// 從同環境的既有 collection 選，或在對話框內匯入新的（components/bruno/SuiteImportPanel.vue）；
// 拖曳或上下移排序（把手可用方向鍵）；設 collection 之間的失敗策略；各 collection 逾時總和超過整次預算時提示（不擋存檔）。
// 介面與其他型別區塊相同（shared/monitor-form-types.ts 的 MonitorFormSectionProps／MonitorFormSectionApi）。
import {
  DEFAULT_BRUNO_SUITE_TIMEOUT, MAX_BRUNO_SUITE_COLLECTIONS, buildBrunoSuiteBody, parseBrunoSuiteConfig,
  type BrunoSuiteConfig, type BrunoSuiteOnFailure,
} from '#shared/bruno-suite-monitor'
import SuiteImportPanel, { type SuiteImportCreated } from '../../../bruno/SuiteImportPanel.vue'

interface SuiteOption { id: number; name: string; steps: number; timeoutSec: number; monitorId: number | null }
interface SelectedSuite extends SuiteOption { missing?: boolean }

const props = withDefaults(defineProps<{
  modelValue: string
  loading?: boolean
  mode?: 'create' | 'edit'
  configuredFields?: string[]
  /** 外殼的表單（讀 timeout 算整次預算） */
  form?: Record<string, any>
}>(), { loading: false, mode: 'create', configuredFields: () => [], form: undefined })
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = (useI18n as any)()

const suites = ref<SuiteOption[]>([])
const loadingSuites = ref(false)
const loadError = ref('')
const pick = ref('')
const touched = ref(false)
const importOpen = ref(false)
const importPanel = ref<{ reset: () => void } | null>(null)
const creatingExample = ref(false)
const dragIndex = ref<number | null>(null)
const dropIndex = ref<number | null>(null)
const liveMessage = ref('')
const toast = useToast()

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
// 整次預算＝表單的逾時（此型別預設與上限 110 秒）
const checkBudget = computed(() => Math.min(DEFAULT_BRUNO_SUITE_TIMEOUT, Number(props.form?.timeout) || DEFAULT_BRUNO_SUITE_TIMEOUT))
const overBudget = computed(() => timeoutTotal.value > checkBudget.value)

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
/** 把 from 那一列移到 to 的位置（拖曳用；上下移是相鄰交換） */
function reorder(from: number, to: number): void {
  const ids = [...config.value.suiteIds]
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return
  const [moved] = ids.splice(from, 1)
  ids.splice(to, 0, moved!)
  write({ suiteIds: ids })
}
function announce(index: number): void {
  const row = selected.value[index]
  if (row) liveMessage.value = t('{name} is now number {position}', { name: row.name, position: index + 1 })
}
/** 鍵盤：把手上按方向鍵移動，焦點跟著那一列 */
async function moveByKey(index: number, delta: -1 | 1): Promise<void> {
  const target = index + delta
  if (props.loading || target < 0 || target >= config.value.suiteIds.length) return
  move(index, delta)
  await nextTick()
  announce(target)
  const handles = document.querySelectorAll<HTMLButtonElement>('[data-testid="bruno-suite-drag-handle"]')
  handles[target]?.focus()
}
function onDragStart(index: number, event: DragEvent): void {
  dragIndex.value = index
  dropIndex.value = index
  if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(index)) }
}
function onDragOver(index: number): void {
  if (dragIndex.value !== null) dropIndex.value = index
}
function onDrop(index: number): void {
  if (dragIndex.value !== null) {
    reorder(dragIndex.value, index)
    announce(index)
  }
  onDragEnd()
}
function onDragEnd(): void {
  dragIndex.value = null
  dropIndex.value = null
}
function appendSuite(suite: SuiteOption): void {
  if (!suites.value.some(row => row.id === suite.id)) suites.value = [suite, ...suites.value]
  if (!config.value.suiteIds.includes(suite.id) && !atLimit.value) write({ suiteIds: [...config.value.suiteIds, suite.id] })
}
function toOption(row: any): SuiteOption {
  return { id: Number(row.id), name: String(row.name), steps: Number(row.steps) || 0, timeoutSec: Number(row.timeoutSec) || 0, monitorId: row.monitorId ?? null }
}
function openImport(): void {
  importPanel.value?.reset()
  importOpen.value = true
}
function onImported({ suite }: SuiteImportCreated): void {
  appendSuite(toOption(suite))
  importOpen.value = false
  toast.add({ title: t('Collection imported'), description: t('{name} · {count} steps. Save the monitor to attach it.', { name: suite.name, count: suite.steps }), color: 'success' })
}
/** 空狀態的「用範例 collection 試試」：建立兩個請求的健康檢查範例並加入清單 */
async function addExample(): Promise<void> {
  creatingExample.value = true
  loadError.value = ''
  try {
    const manifest = brunoTestExample()
    const preview = await $fetch<any>('/api/v1/bruno/tests/preview', { method: 'POST', body: manifest })
    if (!preview.ok) throw new Error(preview.issues?.[0]?.code || t('Example preview failed'))
    const created = await $fetch<any>('/api/v1/bruno/tests', { method: 'POST', body: { ...manifest, digest: preview.digest } })
    appendSuite(toOption(created.data))
  } catch (e: any) {
    loadError.value = e?.data?.message || e?.message || t('Could not create example test')
  } finally {
    creatingExample.value = false
  }
}
function setOnFailure(value: BrunoSuiteOnFailure): void {
  write({ onFailure: value })
}

async function loadSuites(): Promise<void> {
  loadingSuites.value = true
  loadError.value = ''
  try {
    const response = await $fetch<{ data: SuiteOption[] }>('/api/v1/bruno/tests')
    suites.value = (response.data || []).map(toOption)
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
