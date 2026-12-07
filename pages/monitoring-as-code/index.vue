<template>
  <div class="page-container">
    <div class="mb-6 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold text-primary">{{ $t('Import & export monitors') }}</h1>
        <p class="text-xs text-tertiary mt-0.5">{{ $t('Monitoring as code') }} · JSON / YAML</p>
        <p class="text-secondary mt-1">{{ $t('Version your monitors as one JSON/YAML document: declare what should exist, preview the diff, then apply. Secrets are never exported or accepted.') }}</p>
      <div class="rounded border border-[var(--border-color)] p-3 mt-3 text-sm">
        <p class="font-semibold mb-1">{{ $t('What this page does') }}</p>
        <ol class="list-decimal pl-5 space-y-1 text-secondary">
          <li><strong>{{ $t('Load') }}</strong> {{ $t('the current monitors, or start from a JSON / YAML template.') }}</li>
          <li><strong>{{ $t('Edit') }}</strong> {{ $t('the declarative document (one entry per monitor).') }}</li>
          <li><strong>{{ $t('Preview diff') }}</strong> — {{ $t('see what will be created or changed; monitors you omit are never deleted.') }}</li>
          <li><strong>{{ $t('Confirm & apply') }}</strong> — {{ $t('the change is applied to this workspace/environment in one step.') }}</li>
        </ol>
      </div>
        <nav :aria-label="$t('Monitoring as code workflow')" class="flex flex-wrap items-center gap-2 mt-3 text-xs">
          <ol class="flex flex-wrap items-center gap-2">
            <li v-for="(step, index) in workflowSteps" :key="step.label" class="flex items-center gap-2">
              <span v-if="index > 0" class="text-tertiary" aria-hidden="true">&rarr;</span>
              <span :aria-current="step.state === 'current' ? 'step' : undefined"
                :class="step.state === 'done' ? 'text-emerald-400' : step.state === 'current' ? 'text-primary' : 'text-tertiary'">
                <span aria-hidden="true">{{ step.state === 'done' ? '✓' : index + 1 }}</span>
                {{ $t(step.label) }}
              </span>
            </li>
          </ol>
        </nav>
      </div>
      <NuxtLink to="/monitors" class="btn btn-secondary shrink-0 whitespace-nowrap">{{ $t('Back to monitors') }}</NuxtLink>
    </div>

    <div class="card card-body mb-6">
      <div class="flex flex-wrap items-center gap-2 mb-3">
        <button class="btn btn-primary" :disabled="busy" :title="$t('Load current config and preview the diff in one step')" @click="loadCurrentAndPreview">{{ $t('Load current & preview') }}</button>
        <button class="btn btn-secondary" :disabled="busy" :title="$t('Fetch the current configuration into the editor')" @click="loadCurrent">{{ $t('Load current') }}</button>
        <button class="btn btn-secondary" :disabled="busy" :title="$t('Fetch the current configuration and download it as a JSON file')" @click="downloadCurrent">{{ $t('Download current') }}</button>
        <button class="btn btn-secondary" :disabled="busy" :title="$t('Read a .json / .yaml / .yml file into the editor')" @click="fileInput?.click()">{{ $t('Upload file') }}</button>
        <input ref="fileInput" type="file" class="hidden" accept=".json,.yaml,.yml,application/json,text/yaml,text/plain" @change="onFileChange" />
        <button class="btn btn-primary" :disabled="busy || !text" :title="$t('Dry-run: compute the diff without changing anything (Ctrl/Cmd + Enter)')" @click="preview">
          {{ busyAction === 'preview' ? $t('Previewing…') : $t('Preview diff') }} <span class="text-xs opacity-70 ml-1">⌘/Ctrl + Enter</span>
        </button>
        <span class="text-xs text-secondary ml-2">{{ $t('Examples:') }}</span>
        <button class="btn btn-secondary" :disabled="busy" @click="insertExample('json')">JSON</button>
        <button class="btn btn-secondary" :disabled="busy" @click="insertExample('yaml')">YAML</button>
        <button class="btn btn-secondary" :disabled="busy || !text" @click="formatDocument">{{ $t('Format') }}</button>
        <button class="btn btn-secondary" :disabled="!text" @click="copy(text, t('Document copied.'))">{{ $t('Copy') }}</button>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
        <label for="as-code-document" class="text-sm font-semibold">
          {{ $t('Declarative document') }}
          <span class="text-xs text-secondary font-normal">({{ sourceFormat.toUpperCase() }} · {{ $t('{count} monitor(s)', { count: monitorCount }) }})</span>
        </label>
        <span v-if="uploadedName" class="text-xs text-secondary">{{ $t('Loaded file: {name}', { name: uploadedName }) }}</span>
        <span v-if="copied" role="status" class="text-xs text-emerald-400">{{ copied }}</span>
      </div>
      <textarea id="as-code-document" v-model="text" rows="18" maxlength="2000000" :aria-label="$t('Declarative document')" spellcheck="false"
        placeholder='{"version":"1.0","monitors":[]}' class="input-field font-mono text-xs"></textarea>
      <p class="text-xs text-secondary mt-2">
        {{ $t('JSON is sent to the API; YAML pasted here is converted locally before preview/apply. Supported fields are flat monitor attributes plus assertions and visualConfig. Headers, credentials and secret request bodies are never exported or accepted.') }}
      </p>
      <p v-if="undoAvailable" class="text-xs text-secondary mt-2">
        {{ $t('Example inserted.') }}
        <button class="btn btn-secondary ml-2" :disabled="busy" @click="undoExample">{{ $t('Undo') }}</button>
      </p>

      <div v-if="busyAction === 'load' || busyAction === 'export'" role="status" class="flex items-center gap-2 text-sm text-secondary mt-3">
        <span class="spinner w-4 h-4 inline-block"></span> {{ $t('Loading configuration…') }}
      </div>
      <div v-if="error" role="alert" class="mt-3 text-sm text-red-400">
        <p>{{ error }}</p>
        <ul v-if="issues.length" class="list-disc ml-5 mt-1">
          <li v-for="(issue, index) in issues" :key="index">
            <template v-if="issue.path">{{ issue.path }}{{ hintForPath(issue.path) }}: </template>{{ issue.message }}
          </li>
        </ul>
      </div>
    </div>

    <div v-if="busyAction === 'preview'" role="status" class="flex items-center gap-2 text-sm text-secondary mb-4">
      <span class="spinner w-4 h-4 inline-block"></span> {{ $t('Computing plan…') }}
    </div>

    <section v-if="hasPlan" id="plan-section" class="card card-body mb-6">
      <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2 class="text-lg font-bold">{{ $t('Plan') }}</h2>
        <div class="flex flex-wrap items-center gap-2">
          <CommonAppNativeSelect v-model="planFilter" :aria-label="$t('Filter plan by action')" class="select-field w-auto">
            <option value="all">{{ $t('All actions') }}</option>
            <option value="create">{{ $t('Create only') }}</option>
            <option value="update">{{ $t('Update only') }}</option>
            <option value="nochange">{{ $t('Unchanged only') }}</option>
          </CommonAppNativeSelect>
          <button class="btn btn-secondary" @click="copy(planAsText(), t('Plan copied.'))">{{ $t('Copy plan') }}</button>
        </div>
      </div>
      <div class="flex flex-wrap gap-2 mb-3">
        <span class="badge badge-success">{{ $t('{count} to create', { count: counts.create }) }}</span>
        <span class="badge badge-warning">{{ $t('{count} to update', { count: counts.update }) }}</span>
        <span class="badge badge-secondary">{{ $t('{count} unchanged', { count: counts.nochange }) }}</span>
        <span class="badge badge-info">{{ $t('{count} not in document', { count: unmanaged.length }) }}</span>
      </div>
      <p class="text-sm text-secondary mb-4">
        {{ $t('Preview only — nothing has changed yet. Applying creates or updates the monitors below in this environment. Monitors not declared in the document are left untouched (the apply never deletes).') }}
      </p>

      <div v-if="plan.length" class="overflow-x-auto">
        <table class="table">
          <thead>
            <tr><th>{{ $t('Action') }}</th><th>{{ $t('Monitor') }}</th><th>{{ $t('Changes') }}</th><th>{{ $t('Detail') }}</th></tr>
          </thead>
          <tbody>
            <template v-for="(row, index) in filteredPlan" :key="row.name + '-' + index">
              <tr>
                <td><span class="badge" :class="actionBadge(row.action)">{{ actionLabel(row.action) }}</span></td>
                <td>
                  <div class="font-semibold">{{ row.name }}</div>
                  <div v-if="details[row.name]?.type" class="text-xs text-secondary">{{ details[row.name]!.type }}</div>
                </td>
                <td class="text-sm text-secondary">{{ row.changes.join(', ') }}</td>
                <td>
                  <button class="btn btn-secondary" @click="toggleDetail(row.name)">
                    {{ expanded[row.name] ? $t('Hide JSON') : $t('Show JSON') }}
                  </button>
                </td>
              </tr>
              <tr v-if="expanded[row.name]">
                <td colspan="4" class="text-xs">
                  <div class="flex flex-wrap gap-4">
                    <div class="min-w-0 flex-1">
                      <p class="font-semibold mb-1">{{ $t('Before') }}</p>
                      <pre class="input-field overflow-auto text-xs">{{ JSON.stringify(details[row.name]?.before ?? {}, null, 2) }}</pre>
                    </div>
                    <div class="min-w-0 flex-1">
                      <p class="font-semibold mb-1">{{ $t('After') }}</p>
                      <pre class="input-field overflow-auto text-xs">{{ JSON.stringify(details[row.name]?.after ?? {}, null, 2) }}</pre>
                    </div>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <div v-if="unmanaged.length" class="mt-4 p-3 rounded-lg border border-current border-opacity-20 text-sm">
        <p class="font-semibold mb-1">{{ $t('Not in document (left untouched, no deletes)') }}</p>
        <p class="text-secondary">{{ unmanaged.join(', ') }}</p>
      </div>
    </section>

    <section v-else-if="previewRan" id="plan-section" class="card card-body mb-6">
      <h2 class="text-lg font-bold mb-2">{{ $t('Plan') }}</h2>
      <p class="text-sm text-secondary">{{ $t('No changes detected. The document matches the current monitors in this environment.') }}</p>
    </section>

    <div v-if="hasPlan && changeCount > 0" class="card card-body sticky bottom-0 z-20 mb-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <label class="flex items-start gap-2 text-sm">
          <input v-model="confirmed" type="checkbox" class="mt-1" />
          <span>
            {{ $t('I reviewed the plan above and want to apply {count} change(s) to this environment.', { count: changeCount }) }}
            {{ $t('Existing monitors are updated in place; monitors omitted from the document are not deleted.') }}
          </span>
        </label>
        <button class="btn btn-primary shrink-0" :disabled="busy || !confirmed" @click="apply">
          {{ busyAction === 'apply' ? $t('Applying…') : $t('Apply {count} change(s)', { count: changeCount }) }}
        </button>
      </div>
      <label class="flex items-center gap-2 text-sm text-secondary mt-3">
        <input v-model="activate" type="checkbox" />
        {{ $t('Activate after apply (new monitors stay paused otherwise)') }}
      </label>
      <p v-if="reviewedSnapshot && text !== reviewedSnapshot" role="alert" class="text-sm text-red-400 mt-2">
        {{ $t('The document changed after the preview. Run Preview diff again before applying.') }}
      </p>
    </div>

    <section v-if="applied" role="status" class="card card-body mb-6">
      <h2 class="text-lg font-bold mb-2">{{ $t('Apply complete') }}</h2>
      <p class="text-sm text-secondary mb-2">
        {{ $t('{created} created, {updated} updated, {unchanged} unchanged.', { created: applied.created.length, updated: applied.updated.length, unchanged: applied.unchanged.length }) }}
      </p>
      <ul v-if="applied.affected?.length" class="text-sm space-y-1">
        <li v-for="item in applied.affected" :key="item.name + '-' + item.action">
          <span class="badge mr-2" :class="actionBadge(item.action)">{{ actionLabel(item.action) }}</span>
          <NuxtLink v-if="item.id" :to="'/monitors/' + item.id" class="text-primary underline">{{ item.name }}</NuxtLink>
          <span v-else>{{ item.name }}</span>
        </li>
      </ul>
      <p class="text-xs text-secondary mt-3">{{ $t('Affected monitors will re-check on their next scheduled run.') }}</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
definePageMeta({ middleware: ['auth'] })
const { t } = (useI18n as any)()

interface PlanRow { action: 'create' | 'update' | 'nochange'; name: string; changes: string[] }
interface PlanDetail { type?: string; before?: Record<string, unknown>; after?: Record<string, unknown> }
interface ValidationIssue { path: string; message: string }
interface AffectedItem { name: string; id: number | null; action: string }
interface ApplySummary { created: string[]; updated: string[]; unchanged: string[]; affected?: AffectedItem[] }

const JSON_EXAMPLE = `{
  "version": "1.0",
  "monitors": [
    {
      "name": "Example API health",
      "type": "http",
      "url": "https://example.com/health",
      "interval": 60,
      "timeout": 48,
      "method": "GET",
      "keyword": "ok",
      "active": false
    }
  ]
}`
const YAML_EXAMPLE = `version: "1.0"
monitors:
  - name: Example API health
    type: http
    url: https://example.com/health
    interval: 60
    timeout: 48
    method: GET
    keyword: ok
    active: false`

const text = ref('')
const plan = ref<PlanRow[]>([])
const details = ref<Record<string, PlanDetail>>({})
const unmanaged = ref<string[]>([])
const activate = ref(false)
const confirmed = ref(false)
const busyAction = ref<'load' | 'export' | 'preview' | 'apply' | null>(null)
const busy = computed(() => busyAction.value !== null)
const error = ref('')
const issues = ref<ValidationIssue[]>([])
const applied = ref<ApplySummary | null>(null)
const expanded = ref<Record<string, boolean>>({})
const planFilter = ref<'all' | 'create' | 'update' | 'nochange'>('all')
const copied = ref('')
const uploadedName = ref('')
const previousText = ref('')
const previewRan = ref(false)
const reviewedSnapshot = ref('')
const fileInput = ref<HTMLInputElement | null>(null)

const sourceFormat = computed(() => /^\s*[{\[]/.test(text.value) ? 'json' : 'yaml')
const counts = computed(() => ({
  create: plan.value.filter(row => row.action === 'create').length,
  update: plan.value.filter(row => row.action === 'update').length,
  nochange: plan.value.filter(row => row.action === 'nochange').length,
}))
const changeCount = computed(() => counts.value.create + counts.value.update)
const filteredPlan = computed(() => planFilter.value === 'all'
  ? plan.value : plan.value.filter(row => row.action === planFilter.value))
const hasPlan = computed(() => plan.value.length > 0 || unmanaged.value.length > 0)
const undoAvailable = computed(() => previousText.value.length > 0)

interface WorkflowStep { label: string; state: 'done' | 'current' | 'upcoming' }
const workflowSteps = computed<WorkflowStep[]>(() => {
  const labels = ['Load', 'Edit', 'Preview diff', 'Confirm & apply']
  let current = -1
  let doneCount = 0
  if (!text.value.trim()) current = 0
  else if (busyAction.value === 'preview') current = 2
  else if (applied.value) doneCount = labels.length
  else if (previewRan.value) {
    if (hasPlan.value && changeCount.value > 0) current = 3
    else doneCount = 3
  } else current = 1
  const doneBefore = current >= 0 ? current : doneCount
  return labels.map((label, index): WorkflowStep => ({
    label,
    state: index < doneBefore ? 'done' : index === current ? 'current' : 'upcoming',
  }))
})

const monitorCount = computed(() => {
  const doc = parseDocument(false)
  return Array.isArray(doc?.monitors) ? doc.monitors.length : 0
})

// Editing the source invalidates a reviewed plan so a stale diff can never be applied.
watch(text, () => {
  plan.value = []
  details.value = {}
  unmanaged.value = []
  expanded.value = {}
  confirmed.value = false
  previewRan.value = false
  applied.value = null
})

function clearMessages(): void {
  error.value = ''
  issues.value = []
  copied.value = ''
}

function setError(message: string, newIssues: ValidationIssue[] = []): void {
  error.value = message
  issues.value = newIssues
}

function fromCaught(caught: any, fallback: string): void {
  const raw = Array.isArray(caught?.data?.issues) ? caught.data.issues : []
  const parsed: ValidationIssue[] = raw.map((issue: any) => ({
    path: String(issue?.path ?? ''),
    message: String(issue?.message ?? ''),
  }))
  setError(caught?.data?.message || caught?.message || fallback, parsed)
}

function hintForPath(path: string): string {
  const parts = path.split('.').filter(Boolean)
  const key = parts.pop()
  if (!key) return ''
  const indexes = parts.map(part => Number(part)).filter(value => Number.isInteger(value))
  const occurrence = indexes.length ? Math.max(...indexes) + 1 : 1
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`(^|[\\s{"'])${escaped}["']?\\s*[:=]`)
  const hits = text.value.split(/\r?\n/)
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => pattern.test(line))
  const hit = hits[occurrence - 1]
  return hit ? ` (line ${hit.index + 1})` : ''
}

function parseErrorHint(caught: any): ValidationIssue[] {
  const message = String(caught?.message || caught)
  const yamlPosition = caught?.linePos?.[0]
  if (yamlPosition) return [{ path: '', message: t('Line {line}, column {col}: {message}', { line: yamlPosition.line, col: yamlPosition.col, message }) }]
  const lineColumn = message.match(/line (\d+) column (\d+)/i)
  if (lineColumn) return [{ path: '', message: t('Line {line}, column {col}: {message}', { line: lineColumn[1], col: lineColumn[2], message }) }]
  const position = message.match(/position (\d+)/i)
  if (position) {
    const before = text.value.slice(0, Number(position[1])).split(/\r?\n/)
    return [{ path: '', message: t('Line {line}, column {col}: {message}', { line: before.length, col: (before.at(-1) || '').length + 1, message }) }]
  }
  return [{ path: '', message }]
}

function parseDocument(report = true): any | null {
  const raw = text.value.trim()
  if (!raw) {
    if (report) setError(t('Paste a declarative document, upload a file, or load the current configuration first.'))
    return null
  }
  if (raw.length > 2_000_000) {
    if (report) setError(t('Document is too large (limit 2 MB).'))
    return null
  }
  try {
    if (sourceFormat.value === 'json') return JSON.parse(raw)
    const parsed = parseYaml(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('YAML document must be an object')
    return parsed
  } catch (caught: any) {
    if (report) setError(t('Document is not valid {format}.', { format: sourceFormat.value.toUpperCase() }), parseErrorHint(caught))
    return null
  }
}

function download(value: string, filename: string): void {
  const blob = new Blob([value], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

async function loadCurrent(): Promise<boolean> {
  busyAction.value = 'load'
  clearMessages()
  uploadedName.value = ''
  try {
    const res = await $fetch<any>('/api/v1/monitoring/export')
    text.value = JSON.stringify(res.data, null, 2)
    return true
  } catch (caught) { fromCaught(caught, t('Export failed.')); return false }
  finally { busyAction.value = null }
}

async function loadCurrentAndPreview(): Promise<void> {
  if (busy.value) return
  if (await loadCurrent()) {
    await preview()
    nextTick(() => document.getElementById('plan-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
}

async function downloadCurrent(): Promise<void> {
  busyAction.value = 'export'
  clearMessages()
  try {
    const res = await $fetch<any>('/api/v1/monitoring/export')
    const value = JSON.stringify(res.data, null, 2)
    text.value = value
    download(value, `monitoring-${Date.now()}.json`)
  } catch (caught) { fromCaught(caught, t('Export failed.')) }
  finally { busyAction.value = null }
}

async function onFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  clearMessages()
  if (file.size > 2_000_000) { setError(t('File is too large (limit 2 MB).')); return }
  try {
    text.value = await file.text()
    uploadedName.value = file.name
  } catch { setError(t('Could not read the selected file.')) }
}

function insertExample(kind: 'json' | 'yaml'): void {
  clearMessages()
  if (!previousText.value && text.value.trim()) previousText.value = text.value
  text.value = kind === 'json' ? JSON_EXAMPLE : YAML_EXAMPLE
  uploadedName.value = ''
}

function undoExample(): void {
  text.value = previousText.value
  previousText.value = ''
  clearMessages()
}

function formatDocument(): void {
  const doc = parseDocument()
  if (!doc) return
  clearMessages()
  text.value = sourceFormat.value === 'json' ? JSON.stringify(doc, null, 2) : stringifyYaml(doc)
}

async function copy(value: string, success: string): Promise<void> {
  copied.value = ''
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value)
    else {
      const helper = document.createElement('textarea')
      helper.value = value
      document.body.appendChild(helper)
      helper.select()
      document.execCommand('copy')
      helper.remove()
    }
    copied.value = success
  } catch { setError(t('Could not copy to clipboard.'), [{ path: '', message: t('Check clipboard permissions and try again.') }]) }
}

function actionLabel(action: string): string {
  if (action === 'create') return t('Create')
  if (action === 'update') return t('Update')
  if (action === 'nochange') return t('No change')
  return action
}

function actionBadge(action: string): string {
  if (action === 'create') return 'badge-success'
  if (action === 'update') return 'badge-warning'
  if (action === 'nochange') return 'badge-secondary'
  return 'badge-info'
}

function toggleDetail(name: string): void {
  expanded.value[name] = !expanded.value[name]
}

function planAsText(): string {
  const lines = ['Monitoring as code plan', `Generated: ${new Date().toISOString()}`, '']
  for (const row of plan.value) {
    lines.push(`[${actionLabel(row.action).toUpperCase()}] ${row.name}`)
    if (row.changes.length) lines.push(...row.changes.map(change => `  - ${change}`))
    const detail = details.value[row.name]
    if (detail?.before || detail?.after) {
      lines.push(`  before: ${JSON.stringify(detail.before ?? {})}`)
      lines.push(`  after:  ${JSON.stringify(detail.after ?? {})}`)
    }
  }
  if (unmanaged.value.length) lines.push('', `Not in document (left untouched): ${unmanaged.value.join(', ')}`)
  return lines.join('\n')
}

function onPreviewShortcut(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    void preview()
  }
}
onMounted(() => window.addEventListener('keydown', onPreviewShortcut))
onUnmounted(() => window.removeEventListener('keydown', onPreviewShortcut))

async function preview(): Promise<void> {
  const doc = parseDocument()
  if (!doc) return
  busyAction.value = 'preview'
  clearMessages()
  plan.value = []
  details.value = {}
  unmanaged.value = []
  expanded.value = {}
  confirmed.value = false
  applied.value = null
  previewRan.value = false
  try {
    const res = await $fetch<any>('/api/v1/monitoring/plan', { method: 'POST', body: doc })
    plan.value = res.data?.plan || []
    details.value = res.data?.details || {}
    unmanaged.value = res.data?.unmanaged || []
    reviewedSnapshot.value = text.value
    previewRan.value = true
  } catch (caught) {
    fromCaught(caught, t('Preview failed.'))
    reviewedSnapshot.value = ''
  } finally { busyAction.value = null }
}

async function apply(): Promise<void> {
  if (!confirmed.value) return
  if (reviewedSnapshot.value && text.value !== reviewedSnapshot.value) {
    setError(t('The document changed after the preview. Run Preview diff again before applying.'))
    return
  }
  const doc = parseDocument()
  if (!doc) return
  busyAction.value = 'apply'
  clearMessages()
  try {
    const res = await $fetch<any>('/api/v1/monitoring/apply', { method: 'POST', body: { document: doc, activate: activate.value } })
    applied.value = res.data
    plan.value = []
    details.value = {}
    unmanaged.value = []
    previewRan.value = false
    confirmed.value = false
    reviewedSnapshot.value = ''
  } catch (caught) { fromCaught(caught, t('Apply failed.')) }
  finally { busyAction.value = null }
}
</script>
