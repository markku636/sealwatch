<template>
    <!-- Visual diff（網頁跑版） -->
    <div class="section-card space-y-4">
      <h2 class="section-title">{{ $t('Visual diff settings') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Each viewport builds its own baseline and comparison; the first check only creates a baseline. Changing settings invalidates old baselines; accept the new baseline on the monitor detail page.') }}</p>
      <p v-if="visualConfigError" role="alert" data-form-error class="text-sm text-red-400">{{ visualConfigError }}</p>

      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <label class="input-label">{{ $t('Viewports') }}</label>
          <button type="button" class="text-sm underline" :disabled="loading" @click="addVisualViewport">{{ $t('+ Add') }}</button>
        </div>
        <div v-for="(viewport, index) in viewports" :key="index" class="grid gap-2 md:grid-cols-4 items-end">
          <div class="form-group">
            <label class="input-label">{{ $t('Label') }}</label>
            <input :value="viewport.label" type="text" class="input-field" :disabled="loading" @input="setViewport(index, { label: ($event.target as HTMLInputElement).value })" />
          </div>
          <div class="form-group">
            <label class="input-label">{{ $t('Width (px)') }}</label>
            <input :value="viewport.width" type="number" min="320" max="3840" class="input-field" :disabled="loading" @input="setViewport(index, { width: looseNumber(($event.target as HTMLInputElement).value) })" />
          </div>
          <div class="form-group">
            <label class="input-label">{{ $t('Height (px)') }}</label>
            <input :value="viewport.height" type="number" min="400" max="4320" class="input-field" :disabled="loading" @input="setViewport(index, { height: looseNumber(($event.target as HTMLInputElement).value) })" />
          </div>
          <button type="button" class="text-sm underline mb-2" :disabled="loading || viewports.length <= 1" @click="removeVisualViewport(index)">{{ $t('Remove') }}</button>
        </div>
      </div>

      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <label class="input-label">{{ $t('Required elements (selector)') }}</label>
          <button type="button" class="text-sm underline" :disabled="loading" @click="addVisualSelector">{{ $t('+ Add') }}</button>
        </div>
        <div v-for="(item, index) in requiredSelectors" :key="index" class="grid gap-2 md:grid-cols-4 items-end">
          <div class="form-group md:col-span-2">
            <label class="input-label">{{ $t('Selector') }}</label>
            <input :value="item.selector" type="text" class="input-field" placeholder="#hero" :disabled="loading" @input="setSelector(index, { selector: ($event.target as HTMLInputElement).value })" />
          </div>
          <div class="form-group">
            <label class="input-label">{{ $t('Minimum count') }}</label>
            <input :value="item.minCount" type="number" min="1" class="input-field" :disabled="loading" @input="setSelector(index, { minCount: looseNumber(($event.target as HTMLInputElement).value) })" />
          </div>
          <button type="button" class="text-sm underline mb-2" :disabled="loading" @click="removeVisualSelector(index)">{{ $t('Remove') }}</button>
          <div class="form-group">
            <label class="input-label">{{ $t('Minimum width (optional)') }}</label>
            <input :value="item.minWidth" type="number" min="0" class="input-field" :disabled="loading" @input="setSelector(index, { minWidth: looseNumber(($event.target as HTMLInputElement).value) })" />
          </div>
          <div class="form-group md:col-span-3">
            <label class="input-label">{{ $t('Minimum height (optional)') }}</label>
            <input :value="item.minHeight" type="number" min="0" class="input-field" :disabled="loading" @input="setSelector(index, { minHeight: looseNumber(($event.target as HTMLInputElement).value) })" />
          </div>
        </div>
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Ignored selectors (comma-separated)') }}</label>
        <input v-model="f.visualIgnoreSelectors" type="text" class="input-field" placeholder=".timestamp, #ad" :disabled="loading" />
        <p class="text-xs text-gray-400 mt-1">{{ $t('Dynamic content (time, ads, random ids) can be masked to avoid false alarms.') }}</p>
      </div>

      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label">{{ $t('Wait-for element selector') }}</label>
          <input v-model="f.visualWaitForSelector" type="text" class="input-field" placeholder='[data-ready="true"]' :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Baseline strategy') }}</label>
          <CommonAppNativeSelect v-model="f.visualBaselineStrategy" class="select-field" :disabled="loading">
            <option value="manual">{{ $t('manual (accept manually)') }}</option>
            <option value="auto">{{ $t('auto (auto-update stale baselines)') }}</option>
          </CommonAppNativeSelect>
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Wait timeout (ms)') }}</label>
          <input v-model.number="f.visualWaitTimeoutMs" type="number" min="0" max="60000" class="input-field" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Settle wait before screenshot (ms)') }}</label>
          <input v-model.number="f.visualSettleMs" type="number" min="0" max="10000" class="input-field" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Horizontal overflow tolerance (px)') }}</label>
          <input v-model.number="f.visualMaxOverflow" type="number" min="0" max="500" class="input-field" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Diff ratio threshold (0–1)') }}</label>
          <input v-model.number="f.visualDiffThreshold" type="number" min="0" max="1" step="0.001" class="input-field" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Maximum differing pixels (optional)') }}</label>
          <input v-model.number="f.visualMaxDiffPixels" type="number" min="0" class="input-field" :disabled="loading" />
        </div>
      </div>

      <div class="space-y-3">
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="f.visualFullPage" type="checkbox" class="checkbox" :disabled="loading" />
          <span>{{ $t('Capture full page (fullPage)') }}</span>
        </label>
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="f.visualDetectBrokenImages" type="checkbox" class="checkbox" :disabled="loading" />
          <span>{{ $t('Check for broken images') }}</span>
        </label>
      </div>
    </div>
</template>

<script setup lang="ts">
// Visual diff（網頁跑版）：viewports、必要元素、忽略元素、等待與門檻設定。欄位存在外殼的 form.visual*；
// 列表編輯一律換成新陣列再寫回（不直接改 props）。送出前的客戶端檢查在 validate，visualConfig 組裝在 serialize。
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
const { t } = (useI18n as any)()
const visualConfigError = ref('')

interface VisualViewport { label: string; width: number | string; height: number | string }
interface VisualSelector { selector: string; minCount: number | string; minWidth: number | string; minHeight: number | string }
const viewports = computed<VisualViewport[]>(() => props.form.visualViewports || [])
const requiredSelectors = computed<VisualSelector[]>(() => props.form.visualRequiredSelectors || [])

/** 與 v-model.number 相同：parseFloat 不出數字就保留原字串 */
function looseNumber(raw: string): number | string {
  const parsed = parseFloat(raw)
  return Number.isNaN(parsed) ? raw : parsed
}
const addVisualViewport = () => { f.visualViewports = [...viewports.value, { label: `v${viewports.value.length + 1}`, width: 800, height: 600 }] }
const removeVisualViewport = (index: number | string) => {
  if (viewports.value.length > 1) f.visualViewports = viewports.value.filter((_item, position) => position !== Number(index))
}
const setViewport = (index: number, patch: Partial<VisualViewport>) => {
  f.visualViewports = viewports.value.map((item, position) => (position === index ? { ...item, ...patch } : item))
}
const addVisualSelector = () => { f.visualRequiredSelectors = [...requiredSelectors.value, { selector: '', minCount: 1, minWidth: '', minHeight: '' }] }
const removeVisualSelector = (index: number | string) => {
  f.visualRequiredSelectors = requiredSelectors.value.filter((_item, position) => position !== Number(index))
}
const setSelector = (index: number, patch: Partial<VisualSelector>) => {
  f.visualRequiredSelectors = requiredSelectors.value.map((item, position) => (position === index ? { ...item, ...patch } : item))
}

/** 組出 visualConfig 與客戶端檢查結果；完整驗證由 createMonitorSchema 在 server 端做 */
function buildVisualConfig(): { candidate: Record<string, any>; error: string } {
  const form = props.form
  const viewportList = viewports.value.map((v) => ({
    label: String(v.label || '').trim(),
    width: Number(v.width),
    height: Number(v.height),
  }))
  const requiredList = requiredSelectors.value
    .filter((s) => String(s.selector || '').trim())
    .map((s) => ({
      selector: String(s.selector).trim(),
      minCount: Number(s.minCount) || 1,
      ...(s.minWidth !== '' && s.minWidth != null ? { minWidth: Number(s.minWidth) } : {}),
      ...(s.minHeight !== '' && s.minHeight != null ? { minHeight: Number(s.minHeight) } : {}),
    }))
  const ignoreSelectors = String(form.visualIgnoreSelectors || '').split(',').map((s) => s.trim()).filter(Boolean)
  const candidate: Record<string, any> = {
    viewports: viewportList,
    requiredSelectors: requiredList,
    ignoreSelectors,
    waitForSelector: String(form.visualWaitForSelector || '').trim() || null,
    waitTimeoutMs: Number(form.visualWaitTimeoutMs),
    settleMs: Number(form.visualSettleMs),
    fullPage: form.visualFullPage,
    detectBrokenImages: form.visualDetectBrokenImages,
    maxHorizontalOverflowPx: Number(form.visualMaxOverflow),
    diffThreshold: Number(form.visualDiffThreshold),
    baselineStrategy: form.visualBaselineStrategy,
  }
  if (form.visualMaxDiffPixels !== '' && form.visualMaxDiffPixels != null) {
    candidate.maxDiffPixels = Number(form.visualMaxDiffPixels)
  }
  // 基本的客戶端檢查
  if (!viewportList.length || viewportList.some((v) => !v.label || !v.width || !v.height) || new Set(viewportList.map((v) => v.label)).size !== viewportList.length) {
    return { candidate, error: t('Add at least one viewport; labels must be unique and width/height must not be empty.') }
  }
  if (candidate.diffThreshold < 0 || candidate.diffThreshold > 1) {
    return { candidate, error: t('Diff threshold must be between 0 and 1.') }
  }
  return { candidate, error: '' }
}

const api: MonitorFormSectionApi = {
  validate(): string | null {
    visualConfigError.value = buildVisualConfig().error
    return visualConfigError.value || null
  },
  serialize(data: Record<string, unknown>): void {
    data.visualConfig = buildVisualConfig().candidate
  },
}
defineExpose(api)
</script>
