<script setup lang="ts">
definePageMeta({ middleware: ['auth'] })
import BrunoRequestEditor from '../../components/monitor/BrunoRequestEditor.vue'
import { useWorkspace } from '../../composables/useWorkspace'
import { reportSummaryText, compareReportSteps } from '../../server/services/bruno/test-report'

const { t } = (useI18n as any)()
const route = useRoute()
const router = useRouter()
const toast = useToast()
const { environment } = useWorkspace()
const environmentId = computed(() => Number(environment.value?.id || 0) || undefined)
const id = computed(() => Number(route.params.id))
const suite = ref<any>(null)
const runs = ref<any[]>([])
const report = ref<any>(null)
const busy = ref(false)
const error = ref('')
const confirmDelete = ref(false)
const previousReport = ref<any>(null)
const compareRunId = ref('')
const compareLoading = ref(false)
const showCompare = ref(false)
const rerunningIndex = ref<number | null>(null)

function statusClass(status: string | undefined): string {
  if (status === 'pass') return 'text-emerald-500'
  if (status === 'fail') return 'text-red-400'
  if (status === 'error' || status === 'CONFIG_ERROR') return 'text-amber-400'
  if (status === 'running') return 'text-blue-400'
  return 'text-secondary'
}

const editingStep = ref<string | null>(null)
const expandedSteps = ref<Set<number>>(new Set())
const editingSource = ref<string | null>(null)
const sourceDrafts = ref<Record<string, string>>({})
const requestTrials = ref<Record<string, any>>({})
const requestTrialErrors = ref<Record<string, string>>({})
const requestTrialLoading = ref<string | null>(null)
function toggleDetail(index: number) {
  const next = new Set(expandedSteps.value)
  if (next.has(index)) next.delete(index); else next.add(index)
  expandedSteps.value = next
}
const drafts = ref<Record<string, Array<{ name: string; expression: string }>>>({})

function ruleToExpression(rule: any) {
  if (rule?.source === 'status') return 'res.status'
  if (rule?.source === 'responseTime') return 'res.responseTime'
  if (rule?.source === 'header') return `res.headers.${rule.path || ''}`
  if (rule?.source === 'json') return rule.path && rule.path !== '$' ? `res.body${rule.path.slice(1)}` : 'res.body'
  return ''
}

function expressionToRule(name: string, expression: string) {
  const value = expression.trim()
  if (value === 'res.status') return { name, source: 'status' }
  if (value === 'res.responseTime') return { name, source: 'responseTime' }
  const header = /^res\.headers\.([A-Za-z0-9-]{1,128})$/.exec(value)
  if (header) return { name, source: 'header', path: header[1]!.toLowerCase() }
  const body = /^res\.body(?:\.([\s\S]+))?$/.exec(value)
  if (body) return { name, source: 'json', path: '$' + (body[1] ? `.${body[1]}` : '') }
  return null
}

function initDrafts() {
  const next: Record<string, Array<{ name: string; expression: string }>> = {}
  for (const step of suite.value?.steps || []) {
    next[step.path] = (step.extract || []).map((rule: any) => ({ name: rule.name, expression: ruleToExpression(rule) }))
  }
  drafts.value = next
  sourceDrafts.value = Object.fromEntries((suite.value?.steps || []).filter((step: any) => typeof step.source === 'string').map((step: any) => [step.path, step.source]))
}

function addRule(path: string) {
  ;(drafts.value[path] ||= []).push({ name: '', expression: 'res.body.' })
}

function removeRule(path: string, index: number) {
  drafts.value[path]?.splice(index, 1)
}

function collectExtract() {
  const result: Record<string, any[]> = {}
  for (const [path, rules] of Object.entries(drafts.value)) {
    const parsed: any[] = []
    for (const rule of rules) {
      if (!rule.name.trim() && !rule.expression.trim()) continue
      const converted = expressionToRule(rule.name.trim(), rule.expression)
      if (!converted) throw new Error(t('Unsupported extraction expression: {expression}', { expression: rule.expression }))
      parsed.push(converted)
    }
    result[path] = parsed
  }
  return result
}

async function load() {
  error.value = ''
  try {
    const [detail, history] = await Promise.all([
      $fetch<any>(`/api/v1/bruno/tests/${id.value}`),
      $fetch<any>(`/api/v1/bruno/tests/${id.value}/runs`),
    ])
    suite.value = detail.data
    initDrafts()
    runs.value = history.data || []
    if (runs.value.length) {
      const requested = String(route.query.run || '')
      await openRun((runs.value.find(run => run.id === requested) || runs.value[0]!).id)
    }
  } catch (e: any) { error.value = e.data?.message || t('Unable to load test suite') }
}

async function openRun(runId: string) {
  previousReport.value = null
  compareRunId.value = ''
  showCompare.value = false
  try {
    const result = await $fetch<any>(`/api/v1/bruno/tests/${id.value}/runs/${runId}`)
    report.value = result.data
    if (String(route.query.run || '') !== runId) {
      await router.replace({ query: { ...route.query, run: runId } })
    }
  } catch (e: any) { error.value = e.data?.message || t('Unable to load report') }
}

async function run() {
  busy.value = true
  error.value = ''
  try {
    const result = await $fetch<any>(`/api/v1/bruno/tests/${id.value}/run`, { method: 'POST' })
    toast.add({ title: t('Test {status}', { status: result.data.status }), color: result.data.status === 'pass' ? 'success' : 'error' })
    await load()
  } catch (e: any) {
    error.value = e.data?.message || t('Run failed')
  } finally { busy.value = false }
}

async function saveSource(path: string) {
  try {
    await $fetch(`/api/v1/bruno/tests/${id.value}`, { method: 'PUT', body: { stepSources: { [path]: sourceDrafts.value[path] || '' } } })
    toast.add({ title: t('Request saved'), color: 'success' })
    editingSource.value = null
    await load()
  } catch (e: any) {
    error.value = e.data?.message || t('Request save failed')
  }
}

function lastStepResult(index: number): string {
  const step = (report.value?.steps || []).find((candidate: any) => candidate.stepIndex === index)
  return step?.status || '—'
}

const previousRun = computed(() => {
  if (!report.value) return null
  const index = runs.value.findIndex(run => run.id === report.value.id)
  return index >= 0 ? runs.value[index + 1] || null : null
})
const baselineRun = computed(() => runs.value.find(run => String(run.id) === compareRunId.value) || previousRun.value)
const comparison = computed(() => previousReport.value && report.value
  ? compareReportSteps(previousReport.value, report.value) : [])
const maxElapsed = computed(() => Math.max(1, ...(report.value?.steps || []).map((step: any) => Number(step.elapsedMs) || 0)))
function barWidth(ms: number) { return `${Math.max(2, Math.round((Number(ms) || 0) / maxElapsed.value * 100))}%` }
function formatDelta(ms: number) { return ms === 0 ? '±0 ms' : `${ms > 0 ? '+' : '−'}${Math.abs(ms)} ms` }

async function loadBaseline(idToLoad: string | number) {
  if (compareLoading.value) return
  previousReport.value = null
  compareLoading.value = true
  try {
    const result = await $fetch<any>(`/api/v1/bruno/tests/${id.value}/runs/${idToLoad}`)
    previousReport.value = result.data
  } catch (e: any) { error.value = e.data?.message || t('Unable to load the selected run') }
  finally { compareLoading.value = false }
}

async function toggleCompare() {
  if (showCompare.value) { showCompare.value = false; return }
  showCompare.value = true
  if (previousReport.value || !baselineRun.value || compareLoading.value) return
  await loadBaseline(baselineRun.value.id)
}

async function changeBaseline(event: Event) {
  compareRunId.value = (event.target as HTMLSelectElement).value
  if (showCompare.value) await loadBaseline(compareRunId.value)
}

async function copySummary() {
  if (!report.value) return
  try {
    await navigator.clipboard.writeText(reportSummaryText(report.value))
    toast.add({ title: t('Summary copied'), description: t('Step results copied without secrets or response bodies'), color: 'success' })
  } catch { error.value = t('Clipboard unavailable; use Download JSON or HTML instead') }
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(window.location.href)
    toast.add({ title: t('Report link copied'), description: t('Opens this exact run in Bruno Tests'), color: 'success' })
  } catch { error.value = t('Clipboard unavailable') }
}

async function runStep(index: number) {
  rerunningIndex.value = index
  error.value = ''
  try {
    const result = await $fetch<any>(`/api/v1/bruno/tests/${id.value}/run-step`, { method: 'POST', body: { stepIndex: index } })
    toast.add({ title: t('Step {index}: {status}', { index: index + 1, status: result.data.status }),
      description: t('Standalone re-run; variables from earlier steps were empty'),
      color: result.data.status === 'pass' ? 'success' : 'error' })
    showCompare.value = false
    previousReport.value = null
    await load()
  } catch (e: any) { error.value = e.data?.message || t('Step re-run failed') }
  finally { rerunningIndex.value = null }
}

function onShortcut(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !busy.value && suite.value) {
    event.preventDefault()
    void run()
  }
}

function exportCollection(): void {
  if (!suite.value) return
  const payload = {
    name: suite.value.name,
    collectionId: suite.value.collectionId,
    files: (suite.value.steps || []).map((step: any) => ({
      path: step.path, content: sourceDrafts.value[step.path] ?? step.source ?? '',
    })),
    settings: {
      failFast: suite.value.failFast, timeoutSec: suite.value.timeoutSec,
      scheduleIntervalSec: suite.value.scheduleIntervalSec || 0,
    },
    extract: drafts.value,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const link = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = link
  anchor.download = `bruno-suite-${id.value}.json`
  anchor.click()
  URL.revokeObjectURL(link)
}

async function deleteSuite(): Promise<void> {
  busy.value = true
  try {
    await $fetch(`/api/v1/bruno/tests/${id.value}`, { method: 'DELETE' })
    toast.add({ title: t('Test suite deleted'), color: 'success' })
    await navigateTo('/bruno-tests')
  } catch (e: any) {
    error.value = e.data?.message || t('Delete failed')
    confirmDelete.value = false
  } finally { busy.value = false }
}

async function testRequest(step: any): Promise<void> {
  const source = sourceDrafts.value[step.path]
  if (!source || requestTrialLoading.value) return
  requestTrialLoading.value = step.path
  requestTrialErrors.value = { ...requestTrialErrors.value, [step.path]: '' }
  try {
    const result = await $fetch<{ ok: boolean; data: any }>('/api/v1/monitors/test', {
      method: 'POST',
      body: {
        name: `Trial · ${step.name}`, type: 'bruno', body: source,
        interval: 60, timeout: 30, method: 'GET', active: true,
      },
    })
    requestTrials.value = { ...requestTrials.value, [step.path]: result.data }
  } catch (e: any) {
    requestTrialErrors.value = { ...requestTrialErrors.value, [step.path]: e.data?.message || t('Request trial failed') }
  } finally {
    requestTrialLoading.value = null
  }
}

async function saveSettings() {
  try {
    const stepExtract = collectExtract()
    await $fetch(`/api/v1/bruno/tests/${id.value}`, { method: 'PUT', body: {
      name: suite.value.name, failFast: suite.value.failFast, timeoutSec: suite.value.timeoutSec,
      scheduleIntervalSec: Number(suite.value.scheduleIntervalSec || 0), stepExtract,
    } })
    toast.add({ title: t('Settings saved'), color: 'success' })
  } catch (e: any) { error.value = e.data?.message || t('Save failed') }
}

onMounted(() => {
  void load()
  window.addEventListener('keydown', onShortcut)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onShortcut))
</script>

<template>
  <div class="space-y-6">
    <div class="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--bg-primary)]/95 px-2 py-3 backdrop-blur">
      <div>
        <NuxtLink to="/bruno-tests" class="text-xs link">← {{ $t('Bruno Tests') }}</NuxtLink>
        <h1 class="text-2xl font-semibold">{{ suite?.name || $t('Bruno test') }}</h1>
        <p v-if="suite" class="text-sm text-secondary">{{ suite.collectionId }} · {{ $t('{count} steps', { count: suite.steps?.length }) }}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button class="btn btn-secondary" :disabled="!suite" @click="exportCollection">{{ $t('btExportCollection') }}</button>
        <button class="btn btn-danger" :disabled="busy || !suite" @click="confirmDelete = true">{{ $t('btDeleteSuite') }}</button>
        <button class="btn btn-primary" :disabled="busy || !suite" @click="run">{{ busy ? $t('Running…') : $t('btRunTest') }}</button>
        <span class="self-center text-xs text-secondary">⌘/Ctrl + Enter</span>
      </div>
    </div>
    <p v-if="error" role="alert" class="text-red-400">{{ error }}</p>
    <p v-if="!suite">{{ $t('Loading…') }}</p>
    <template v-else>
      <details class="card p-5">
        <summary class="cursor-pointer font-semibold">{{ $t('Settings (name, fail-fast, timeout)') }}</summary>
        <div class="space-y-4 mt-4">
        <div class="grid sm:grid-cols-3 gap-4 items-end">
          <label class="text-sm">{{ $t('Name') }}<input v-model="suite.name" class="input-field mt-1" /></label>
          <label class="flex items-center gap-2 text-sm"><input v-model="suite.failFast" type="checkbox" /> {{ $t('btStopFirst') }}</label>
          <label class="text-sm">{{ $t('Total timeout (s)') }}<input v-model.number="suite.timeoutSec" type="number" min="30" max="180" class="input-field mt-1" /></label>
          <label class="text-sm">{{ $t('Schedule') }}
            <CommonAppNativeSelect v-model.number="suite.scheduleIntervalSec" class="input-field mt-1">
              <option :value="0">{{ $t('Off (manual only)') }}</option>
              <option :value="300">{{ $t('Every 5 minutes') }}</option>
              <option :value="900">{{ $t('Every 15 minutes') }}</option>
              <option :value="3600">{{ $t('Every hour') }}</option>
            </CommonAppNativeSelect>
          </label>
        </div>
        <p v-if="suite.nextRunAt" class="text-xs text-secondary">{{ $t('Next scheduled run: {time}', { time: new Date(suite.nextRunAt).toLocaleString() }) }}</p>
        <button class="btn btn-secondary btn-sm" @click="saveSettings">{{ $t('btSaveSettings') }}</button>
        </div>
      </details>

      <section class="card p-5 overflow-x-auto">
        <h2 class="font-semibold mb-3">{{ $t('Steps') }}</h2>
        <table class="table">
          <thead><tr><th>#</th><th>{{ $t('Name') }}</th><th>{{ $t('Method') }}</th><th>{{ $t('Path') }}</th><th>{{ $t('Extract') }}</th><th>{{ $t('Last') }}</th><th></th></tr></thead>
          <tbody>
            <template v-for="(step, index) in suite.steps" :key="step.path">
              <tr>
                <td>{{ Number(index) + 1 }}</td><td>{{ step.name }}</td><td>{{ step.method }}</td>
                <td class="font-mono text-xs">{{ step.path }}</td>
                <td class="text-xs">{{ step.extract.map((rule: any) => rule.name).join(', ') || '—' }}</td>
                <td class="text-xs">
                  <span :class="lastStepResult(Number(index)) === 'pass' ? 'text-emerald-500' : lastStepResult(Number(index)) === 'fail' ? 'text-red-400' : 'text-secondary'">
                    {{ lastStepResult(Number(index)) }}
                  </span>
                </td>
                <td class="text-right space-x-1">
                  <button v-if="typeof step.source === 'string'" class="btn btn-secondary btn-sm" @click="editingSource = editingSource === step.path ? null : step.path">{{ editingSource === step.path ? $t('btCloseRequest') : $t('btEditRequest') }}</button>
                  <button class="btn btn-secondary btn-sm" @click="editingStep = editingStep === step.path ? null : step.path">{{ editingStep === step.path ? $t('Close') : $t('Edit extract') }}</button>
                </td>
              </tr>
              <tr v-if="editingSource === step.path">
                <td colspan="7" class="bg-[var(--bg-secondary)]">
                  <div class="space-y-3 py-2">
                    <p class="text-xs text-secondary">{{ $t('Uses the shared Bruno request editor; scripts and tests are not executed, variables come from the current environment.') }}</p>
                    <BrunoRequestEditor
                      v-model="sourceDrafts[step.path]"
                      :environment-id="environmentId"
                      :disabled="busy"
                      :trial-result="requestTrials[step.path]"
                      :trial-loading="requestTrialLoading === step.path"
                      :trial-error="requestTrialErrors[step.path] || ''"
                      @send="testRequest(step)"
                    />
                    <div class="flex flex-wrap gap-2">
                      <button class="btn btn-primary btn-sm" :disabled="busy" @click="saveSource(step.path)">{{ $t('btSaveRequest') }}</button>
                      <button class="btn btn-secondary btn-sm" @click="editingSource = null">{{ $t('btCloseRequest') }}</button>
                    </div>
                  </div>
                </td>
              </tr>
              <tr v-if="editingStep === step.path">
                <td colspan="7" class="bg-[var(--bg-secondary)]">
                  <div class="space-y-2 py-2">
                    <div v-for="(rule, ruleIndex) in (drafts[step.path] || [])" :key="ruleIndex" class="flex flex-wrap gap-2 items-center">
                      <input v-model="rule.name" class="input-field" :placeholder="$t('variable name')" :aria-label="$t('Extract variable name')" />
                      <input v-model="rule.expression" class="input-field flex-1" placeholder="res.body.token" :aria-label="$t('Extract expression')" />
                      <button class="btn btn-danger btn-sm" @click="removeRule(step.path, ruleIndex)">{{ $t('Remove') }}</button>
                    </div>
                    <p class="text-xs text-secondary">{{ $t('Only declarative expressions are accepted: res.status, res.responseTime, res.headers.name, res.body.path. Values are never shown in reports.') }}</p>
                    <button class="btn btn-secondary btn-sm" @click="addRule(step.path)">{{ $t('Add extraction') }}</button>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </section>

      <section class="card p-5">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 class="font-semibold">{{ $t('btReports') }}</h2>
            <p v-if="report?.summary?.scope === 'step'" class="text-xs text-amber-400">
              {{ $t('Single-step report · step {index} re-run in isolation', { index: (report.summary.stepIndex ?? 0) + 1 }) }}
            </p>
          </div>
          <div v-if="report" class="flex flex-wrap gap-2">
            <button class="btn btn-secondary btn-sm" @click="copySummary">{{ $t('Copy summary') }}</button>
            <button class="btn btn-secondary btn-sm" @click="copyLink">{{ $t('Copy link') }}</button>
            <label v-if="runs.length > 1" class="flex items-center gap-1 text-xs text-secondary">
              {{ $t('Compare with') }}
              <CommonAppNativeSelect class="input-field text-xs" :aria-label="$t('Baseline run for comparison')" :model-value="baselineRun?.id || ''" @change="changeBaseline">
                <option v-for="run in runs.filter(candidate => String(candidate.id) !== String(report?.id))" :key="run.id" :value="run.id">
                  #{{ run.id }} · {{ run.status }}
                </option>
              </CommonAppNativeSelect>
            </label>
            <button class="btn btn-secondary btn-sm" :disabled="!baselineRun || compareLoading" @click="toggleCompare">
              {{ compareLoading ? $t('Loading…') : showCompare ? $t('Hide comparison') : $t('Compare #{id}', { id: baselineRun?.id || '—' }) }}
            </button>
            <a class="btn btn-secondary btn-sm" :href="`/api/v1/bruno/tests/${id}/runs/${report.id}/export?format=json`">{{ $t('btDownloadJson') }}</a>
            <a class="btn btn-secondary btn-sm" :href="`/api/v1/bruno/tests/${id}/runs/${report.id}/export?format=csv`">{{ $t('btDownloadCsv') }}</a>
            <a class="btn btn-secondary btn-sm" :href="`/api/v1/bruno/tests/${id}/runs/${report.id}/export?format=html`">{{ $t('btDownloadHtml') }}</a>
          </div>
        </div>
        <div v-if="!runs.length" class="text-sm text-secondary">{{ $t('No runs yet. Press “Run test” to generate the first report.') }}</div>
        <div v-else class="space-y-4">
          <div class="flex flex-wrap gap-2">
            <button v-for="run in runs" :key="run.id" class="btn btn-sm"
              :class="report?.id === run.id ? 'btn-primary' : 'btn-secondary'" @click="openRun(run.id)">
              #{{ run.id }} · <span :class="statusClass(run.status)">{{ run.status }}</span>
              · {{ new Date(run.startedAt).toLocaleString() }}
            </button>
          </div>
          <div v-if="report" class="space-y-3">
            <div class="flex flex-wrap items-center gap-2 text-sm">
              <span class="rounded px-2 py-0.5 text-xs font-semibold bg-[var(--bg-tertiary)]" :class="statusClass(report.status)">{{ report.status }}</span>
              <span>{{ $t('{passed} passed / {failed} failed / {skipped} skipped', { passed: report.summary.passed, failed: report.summary.failed, skipped: report.summary.skipped }) }}</span>
              <span class="text-secondary">· {{ report.summary.durationMs }} ms</span>
              <span v-if="report.summary.extractedNames?.length" class="text-xs text-secondary">
                · {{ $t('variables') }}: {{ report.summary.extractedNames.join(', ') }}
              </span>
            </div>
            <div v-if="showCompare && previousReport" class="rounded border border-[var(--border-color)] p-3">
              <p class="text-xs font-semibold mb-2">{{ $t('Run #{from} → #{to}', { from: previousReport.id, to: report.id }) }}</p>
              <div class="overflow-x-auto">
                <table class="table text-xs">
                  <thead><tr><th>#</th><th>{{ $t('Step') }}</th><th>{{ $t('Status change') }}</th><th>HTTP</th><th>{{ $t('Time') }}</th></tr></thead>
                  <tbody>
                    <tr v-for="row in comparison" :key="row.stepIndex">
                      <td>{{ row.stepIndex + 1 }}</td>
                      <td>{{ row.name }}</td>
                      <td>
                        <span :class="statusClass(row.from || undefined)">{{ row.from || $t('new') }}</span> →
                        <span class="font-semibold" :class="statusClass(row.to)">{{ row.to }}</span>
                        <span v-if="row.direction === 'regression'" class="ml-1 text-red-400">{{ $t('regression') }}</span>
                        <span v-else-if="row.direction === 'improvement'" class="ml-1 text-emerald-500">{{ $t('fixed') }}</span>
                      </td>
                      <td>{{ row.fromHttpStatus ?? '—' }} → {{ row.toHttpStatus ?? '—' }}</td>
                      <td :class="row.elapsedDeltaMs > 0 ? 'text-amber-400' : 'text-emerald-500'">{{ formatDelta(row.elapsedDeltaMs) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <div class="overflow-x-auto">
              <table class="table">
                <thead><tr><th>#</th><th>{{ $t('Name') }}</th><th>{{ $t('Status') }}</th><th>HTTP</th><th>{{ $t('Elapsed') }}</th><th>{{ $t('Assertions') }}</th><th>{{ $t('Extracted') }}</th><th>{{ $t('Error') }}</th><th></th></tr></thead>
                <tbody>
                  <template v-for="step in report.steps" :key="step.stepIndex">
                    <tr>
                      <td>{{ step.stepIndex + 1 }}</td>
                      <td>{{ step.name }} <span class="text-xs text-secondary">{{ step.method }}</span></td>
                      <td><span class="font-semibold" :class="statusClass(step.status)">{{ step.status }}</span></td>
                      <td>{{ step.httpStatus ?? '—' }}</td>
                      <td>
                        <div class="text-xs">{{ step.elapsedMs }} ms</div>
                        <div class="w-16 h-1 rounded bg-[var(--bg-tertiary)]" role="img" :aria-label="$t('{ms} milliseconds', { ms: step.elapsedMs })">
                          <div class="h-full rounded bg-[var(--uk-primary)]" :style="{ width: barWidth(step.elapsedMs) }"></div>
                        </div>
                      </td>
                      <td class="text-xs">
                        <button v-if="step.assertions?.rules?.length" class="link" @click="toggleDetail(step.stepIndex)">
                          {{ $t('{passed} / {total} passed', { passed: step.assertions.rules.filter((rule: any) => rule.passed).length, total: step.assertions.rules.length }) }} · {{ expandedSteps.has(step.stepIndex) ? $t('hide') : $t('details') }}
                        </button>
                        <template v-else>—</template>
                      </td>
                      <td class="text-xs text-secondary">{{ step.extractedNames?.length ? step.extractedNames.join(', ') : '—' }}</td>
                      <td class="text-xs">{{ step.errorCode || '—' }}</td>
                      <td class="text-right">
                        <button class="btn btn-secondary btn-sm" :disabled="busy || rerunningIndex !== null"
                          :title="$t('Re-run step {index} alone (variables from earlier steps are empty)', { index: step.stepIndex + 1 })"
                          @click="runStep(step.stepIndex)">
                          {{ rerunningIndex === step.stepIndex ? $t('Running…') : $t('Re-run') }}
                        </button>
                      </td>
                    </tr>
                    <tr v-if="expandedSteps.has(step.stepIndex) && step.assertions?.rules?.length">
                      <td colspan="9" class="bg-[var(--bg-secondary)]">
                        <table class="table text-xs">
                          <thead><tr><th>{{ $t('Rule') }}</th><th>{{ $t('Source') }}</th><th>{{ $t('Operator') }}</th><th>{{ $t('Actual') }}</th><th>{{ $t('Passed') }}</th><th>{{ $t('Reason') }}</th></tr></thead>
                          <tbody>
                            <tr v-for="rule in step.assertions.rules" :key="rule.ruleId">
                              <td class="font-mono">{{ rule.ruleId }}</td>
                              <td>{{ rule.source }}{{ rule.path ? ` ${rule.path}` : '' }}</td>
                              <td>{{ rule.operator }}</td>
                              <td class="font-mono">{{ rule.actual ?? '—' }}</td>
                              <td>{{ rule.passed ? $t('yes') : $t('no') }}</td>
                              <td>{{ rule.reason }}</td>
                            </tr>
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  </template>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </template>

    <div v-if="confirmDelete" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50" @click.self="confirmDelete = false">
      <div class="card card-body max-w-md w-full mx-4 space-y-4">
        <h3 class="text-lg font-semibold">{{ $t('btDeleteSuite') }}</h3>
        <p class="text-sm text-secondary">{{ $t('btDeleteSuiteHint') }}</p>
        <div class="flex justify-end gap-2">
          <button class="btn btn-secondary" @click="confirmDelete = false">{{ $t('btCancel') }}</button>
          <button class="btn btn-danger" :disabled="busy" @click="deleteSuite">{{ $t('btDeleteSuite') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>
