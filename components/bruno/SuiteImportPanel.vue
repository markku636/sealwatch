<script setup lang="ts">
// 匯入 Bruno collection 的表單（四種來源＋逐檔預覽＋伺服器預覽＋建立）。
// 從 pages/bruno-tests/new.vue 抽出（計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md §3.2 P2），
// 新增頁與 bruno-suite 監控表單的「匯入 collection」對話框共用。建立成功後 emit created，導頁／加入清單由呼叫端決定。
import type { BrunoFile } from '../../shared/types/bruno'
import { readBrunoZip } from '../../composables/useBruno'
import { summarizeBruFile, findDuplicateBruPaths } from '../../composables/useBrunoTestExample'

export interface SuiteImportCreated {
  /** POST /api/v1/bruno/tests 回傳的 suiteDTO */
  suite: { id: number; name: string; steps: number; timeoutSec: number; monitorId: number | null; [key: string]: unknown }
  /** 「建立並執行」時的執行結果 */
  run?: { status: string; [key: string]: unknown }
}

const props = withDefaults(defineProps<{
  /** 顯示「建立並執行」（監控表單的對話框不需要：存檔後由監控排程執行） */
  allowRun?: boolean
  /** 建立按鈕文字（預設 Create test） */
  createLabel?: string
}>(), { allowRun: true, createLabel: '' })
const emit = defineEmits<{ created: [value: SuiteImportCreated] }>()

const { t } = (useI18n as any)()
const { canManage } = useWorkspace()
const source = ref<'files' | 'zip' | 'paste' | 'import'>('files')
const files = ref<BrunoFile[]>([])
const pasted = ref('')
const importText = ref('')
const zipName = ref('')
const advanced = ref(false)
const collectionId = ref('collection')
const name = ref('')
const variablesText = ref('')
const secretsText = ref('')
const busy = ref(false)
const error = ref('')
const preview = ref<any>(null)
const nameTouched = ref(false)

function setSource(value: string) { source.value = value as 'files' | 'zip' | 'paste' | 'import'; preview.value = null }

function applyImport(): void {
  try {
    const data = JSON.parse(importText.value)
    if (!data || !Array.isArray(data.files) || !data.files.length) throw new Error(t('JSON must contain a non-empty files array'))
    const normalized = data.files.map((file: any) => {
      if (!file || typeof file.path !== 'string' || typeof file.content !== 'string') throw new Error(t('Each file needs path and content'))
      return { path: file.path, content: file.content } as BrunoFile
    })
    name.value = String(data.name || '').slice(0, 200)
    collectionId.value = String(data.collectionId || 'collection').slice(0, 100)
    files.value = normalized
    source.value = 'files'
    preview.value = null
    error.value = t('Imported {count} file(s). Review and preview to create.', { count: normalized.length })
  } catch (e: any) {
    error.value = e?.message || t('Invalid collection JSON')
  }
}

function loadExample() {
  const example = brunoTestExample()
  name.value = example.name
  collectionId.value = example.collectionId
  variablesText.value = ''
  secretsText.value = ''
  files.value = example.files
  pasted.value = ''
  source.value = 'files'
  preview.value = null
}

const fileInput = ref<HTMLInputElement | null>(null)
const zipInput = ref<HTMLInputElement | null>(null)

const manifestFiles = computed<BrunoFile[]>(() => {
  if (source.value === 'paste') {
    return pasted.value.trim() ? [{ path: 'request.bru', content: pasted.value.trimEnd() + '\n' }] : []
  }
  return files.value
})

const fileSummaries = computed(() => manifestFiles.value.map(file => summarizeBruFile(file)))
const duplicatePaths = computed(() => findDuplicateBruPaths(manifestFiles.value))
const emptyFiles = computed(() => manifestFiles.value.filter(file => !file.content.trim()).map(file => file.path))
const formIssues = computed<string[]>(() => {
  const issues: string[] = []
  if (!name.value.trim()) issues.push(t('Name is required.'))
  else if (name.value.trim().length > 200) issues.push(t('Name must be 200 characters or fewer.'))
  if (!collectionId.value.trim()) issues.push(t('Collection ID is required.'))
  else if (collectionId.value.trim().length > 100) issues.push(t('Collection ID must be 100 characters or fewer.'))
  if (!manifestFiles.value.length) issues.push(t('Add at least one .bru file, a ZIP, or a pasted request.'))
  if (duplicatePaths.value.length) issues.push(t('Duplicate file path(s): {paths}. Remove one to keep the run order unambiguous.', { paths: duplicatePaths.value.join(', ') }))
  if (emptyFiles.value.length) issues.push(t('Empty file(s): {paths}.', { paths: emptyFiles.value.join(', ') }))
  return issues
})

function parseLines(text: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const match = /^\s*([A-Za-z_][\w.-]*)\s*:\s*(.*?)\s*$/.exec(line)
    if (match && match[1]) result[match[1]] = match[2] || ''
  }
  return result
}

function payload(digest?: string) {
  return {
    collectionId: collectionId.value, name: name.value, files: manifestFiles.value,
    variables: parseLines(variablesText.value),
    ...(canManage.value && secretsText.value.trim() ? { secrets: parseLines(secretsText.value) } : {}),
    ...(digest ? { digest } : {}),
  }
}

async function onFiles(event: Event) {
  const input = event.target as HTMLInputElement
  files.value = []
  for (const file of Array.from(input.files || [])) {
    files.value.push({ path: file.name, content: await file.text() })
  }
  preview.value = null
}

async function onZip(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  zipName.value = file.name
  files.value = (await readBrunoZip(file)).files
  preview.value = null
}

function clearFiles() {
  files.value = []
  pasted.value = ''
  importText.value = ''
  zipName.value = ''
  preview.value = null
  error.value = ''
}

/** 對話框重開時清空（新增頁不需要） */
function reset(): void {
  clearFiles()
  source.value = 'files'
  collectionId.value = 'collection'
  name.value = ''
  variablesText.value = ''
  secretsText.value = ''
  nameTouched.value = false
}

watch([source, collectionId, name, variablesText, secretsText, manifestFiles], () => { preview.value = null }, { deep: true })

async function doPreview() {
  nameTouched.value = true
  if (formIssues.value.length) { error.value = formIssues.value[0]!; return }
  busy.value = true
  error.value = ''
  try {
    if (!manifestFiles.value.length) throw new Error(t('Add at least one .bru file'))
    preview.value = await $fetch('/api/v1/bruno/tests/preview', { method: 'POST', body: payload() })
  } catch (e: any) { error.value = e.data?.message || e.message || t('Preview failed') }
  finally { busy.value = false }
}

async function create(andRun = false) {
  if (!preview.value?.digest) return
  busy.value = true
  error.value = ''
  try {
    const result = await $fetch<any>('/api/v1/bruno/tests', { method: 'POST', body: payload(preview.value.digest) })
    let run: SuiteImportCreated['run']
    if (andRun) run = (await $fetch<any>(`/api/v1/bruno/tests/${result.data.id}/run`, { method: 'POST' })).data
    emit('created', { suite: result.data, ...(run ? { run } : {}) })
  } catch (e: any) { error.value = e.data?.message || t('Create failed') }
  finally { busy.value = false }
}

defineExpose({ reset })
</script>

<template>
  <div class="space-y-6" data-testid="bruno-suite-import-panel">
    <section class="card p-5 space-y-4">
      <div class="grid sm:grid-cols-2 gap-4">
        <label class="block text-sm">{{ $t('Name') }} <span class="text-red-400">*</span>
          <input v-model="name" class="input-field mt-1" :aria-invalid="nameTouched && !name.trim()" :placeholder="$t('Checkout flow')" data-testid="bruno-import-name" @blur="nameTouched = true" />
          <span v-if="nameTouched && !name.trim()" class="text-xs text-red-400">{{ $t('A name is required to create a test.') }}</span>
        </label>
        <label class="block text-sm">{{ $t('Collection ID') }} <span class="text-red-400">*</span>
          <input v-model="collectionId" class="input-field mt-1" placeholder="collection" data-testid="bruno-import-collection-id" />
          <span class="block text-xs text-secondary mt-1">{{ $t('Groups this suite with its sources and secrets.') }}</span>
        </label>
      </div>
      <div class="flex flex-wrap gap-3 items-center">
        <button v-for="item in [{v:'files',l:'.bru files'},{v:'zip',l:'ZIP collection'},{v:'paste',l:'Paste request'},{v:'import',l:'Import JSON'}]" :key="item.v" type="button"
          class="btn btn-sm" :class="source === item.v ? 'btn-primary' : 'btn-secondary'" :data-testid="`bruno-import-source-${item.v}`" @click="setSource(item.v)">{{ $t(item.l) }}</button>
        <button type="button" class="btn btn-secondary btn-sm" data-testid="bruno-import-example" @click="loadExample">{{ $t('Load example') }}</button>
      </div>
      <div v-if="source === 'files'">
        <input ref="fileInput" type="file" multiple accept=".bru,.json" class="block text-sm" data-testid="bruno-import-files" @change="onFiles" />
        <p class="text-xs text-secondary mt-1">{{ $t('{count} file(s) loaded. Alphabetical order is the run order.', { count: manifestFiles.length }) }}</p>
      </div>
      <div v-else-if="source === 'zip'">
        <input ref="zipInput" type="file" accept=".zip" class="block text-sm" @change="onZip" />
        <p class="text-xs text-secondary mt-1">{{ zipName || $t('No ZIP selected') }} · {{ $t('{count} file(s)', { count: manifestFiles.length }) }}</p>
      </div>
      <div v-else-if="source === 'paste'">
        <textarea v-model="pasted" rows="12" class="input-field w-full font-mono text-xs" :placeholder="$t('Paste one .bru request')" data-testid="bruno-import-paste"></textarea>
      </div>
      <div v-else>
        <textarea v-model="importText" rows="12" class="input-field w-full font-mono text-xs" placeholder='{"name":"Checkout","collectionId":"collection","files":[{"path":"01-health.bru","content":"..."}]}' data-testid="bruno-import-json"></textarea>
        <button type="button" class="btn btn-secondary btn-sm mt-2" :disabled="!importText.trim()" data-testid="bruno-import-json-load" @click="applyImport">{{ $t('Load collection') }}</button>
        <p class="text-xs text-secondary mt-1">{{ $t('Paste the JSON produced by “Export collection” on a Bruno test detail page.') }}</p>
      </div>
      <div v-if="fileSummaries.length" class="rounded border border-[var(--border-color)] p-3">
        <div class="flex items-center justify-between gap-2 mb-2">
          <p class="text-xs font-semibold text-secondary">{{ $t('Step preview · {count} file(s), run in this order', { count: fileSummaries.length }) }}</p>
          <button type="button" class="btn btn-secondary btn-sm" @click="clearFiles">{{ $t('Clear') }}</button>
        </div>
        <div class="overflow-x-auto">
          <table class="table text-xs">
            <thead><tr><th>#</th><th>{{ $t('File') }}</th><th>{{ $t('Method') }}</th><th>{{ $t('Name') }}</th><th>{{ $t('Check') }}</th></tr></thead>
            <tbody>
              <tr v-for="(summary, index) in fileSummaries" :key="`${summary.path}-${index}`">
                <td>{{ index + 1 }}</td>
                <td class="font-mono">{{ summary.path }}</td>
                <td>{{ summary.method }}</td>
                <td>{{ summary.name }}</td>
                <td>
                  <span v-if="duplicatePaths.includes(summary.path)" class="text-red-400">{{ $t('duplicate path') }}</span>
                  <span v-else-if="!manifestFiles[index]?.content.trim()" class="text-red-400">{{ $t('empty') }}</span>
                  <span v-else-if="summary.method === '—'" class="text-amber-400">{{ $t('no request found') }}</span>
                  <span v-else class="text-emerald-500">{{ $t('ready') }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <details class="text-sm" :open="advanced">
        <summary class="cursor-pointer text-secondary">{{ $t('Advanced: variables & secrets') }}</summary>
        <div class="space-y-3 mt-3">
          <label class="block"><i18n-t keypath="Extra variables (one {format} per line)" tag="span" scope="global"><template #format><code>name: value</code></template></i18n-t>
            <textarea v-model="variablesText" rows="3" class="input-field w-full mt-1" placeholder="baseUrl: https://api.example.com"></textarea>
          </label>
          <label v-if="canManage" class="block">{{ $t('Secrets (stored encrypted, never returned)') }}
            <textarea v-model="secretsText" rows="3" class="input-field w-full mt-1" placeholder="token: abc123"></textarea>
          </label>
        </div>
      </details>
      <ul v-if="formIssues.length" class="text-xs text-amber-400 list-disc list-inside space-y-0.5">
        <li v-for="issue in formIssues" :key="issue">{{ issue }}</li>
      </ul>
      <div class="flex flex-wrap gap-3">
        <button type="button" class="btn btn-secondary" :disabled="busy || formIssues.length > 0" data-testid="bruno-import-preview" @click="doPreview">{{ busy ? $t('Working…') : $t('Preview') }}</button>
        <button type="button" class="btn btn-primary" :disabled="busy || !preview?.digest || formIssues.length > 0" data-testid="bruno-import-create" @click="create()">{{ props.createLabel || $t('Create test') }}</button>
        <button v-if="allowRun" type="button" class="btn btn-secondary" :disabled="busy || !preview?.digest || formIssues.length > 0" @click="create(true)">{{ $t('Create & run') }}</button>
        <span v-if="!preview" class="self-center text-xs text-secondary">{{ $t('Preview required before creating.') }}</span>
      </div>
      <p v-if="error" role="alert" class="text-red-400" data-testid="bruno-import-error">{{ error }}</p>
    </section>
    <section v-if="preview" class="card p-5" data-testid="bruno-import-preview-result">
      <h2 class="font-semibold mb-3">{{ $t('Preview') }}</h2>
      <p v-if="preview.issues?.length" class="text-red-400 text-sm">{{ preview.issues.map((i: any) => `${i.file || 'manifest'}: ${i.code}`).join(' · ') }}</p>
      <div v-else class="overflow-x-auto">
        <table class="table">
          <thead><tr><th>#</th><th>{{ $t('Name') }}</th><th>{{ $t('Method') }}</th><th>{{ $t('Path') }}</th><th>{{ $t('Extract') }}</th></tr></thead>
          <tbody>
            <tr v-for="(step, index) in preview.steps" :key="step.path">
              <td>{{ Number(index) + 1 }}</td><td>{{ step.name }}</td><td>{{ step.method }}</td>
              <td class="font-mono text-xs">{{ step.path }}</td>
              <td class="text-xs">{{ step.extract.map((rule: any) => rule.name).join(', ') || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
