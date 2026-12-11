<template>
  <div class="page-container">
    <div class="mb-6 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold text-primary">{{ $t('Bulk website audit') }}</h1>
        <p class="text-secondary mt-1">{{ $t('Inspect up to 20 URLs with the same bounded checks as the one-shot audit. Results are sorted by risk so problems surface first.') }}</p>
      </div>
      <NuxtLink to="/dashboard" class="btn btn-secondary shrink-0 whitespace-nowrap">{{ $t('Back to dashboard') }}</NuxtLink>
    </div>

    <nav class="mode-nav flex flex-wrap items-center gap-2 mb-6" :aria-label="$t('Audit and security modes')">
      <NuxtLink v-for="link in auditNavLinks" :key="link.key" :to="link.to"
        class="btn"
        :class="activeMode === link.key ? 'btn-primary' : 'btn-secondary'"
        :aria-current="activeMode === link.key ? 'page' : undefined">
        {{ $t(link.label) }}
      </NuxtLink>
    </nav>

    <div class="card card-body mb-6">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <label class="block flex-1 min-w-64">
          <span class="text-sm text-toned">{{ $t('URLs') }} <span class="text-tertiary">{{ $t('(one per line or comma/space separated, max {max})', { max: MAX_URLS }) }}</span></span>
          <textarea v-model="rawUrls" rows="8" maxlength="20000" :aria-label="$t('URLs to audit')"
            placeholder="https://esim.226network.com/&#10;https://www.airalo.com/" class="input-field mt-1 font-mono text-sm"></textarea>
        </label>
      </div>
      <div class="mt-2 text-sm" aria-live="polite">
        <span :class="urls.length === MAX_URLS ? 'text-amber-500' : 'text-tertiary'">{{ $t('{count} / {max} valid URLs', { count: urls.length, max: MAX_URLS }) }}</span>
        <span v-if="invalidEntries.length" class="text-amber-500 ml-3">{{ $t('{count} skipped — {summary}', { count: invalidEntries.length, summary: invalidSummary }) }}</span>
        <span v-if="overLimitCount" class="text-amber-500 ml-3">{{ $t('{count} extra URL(s) ignored', { count: overLimitCount }) }}</span>
      </div>
      <div class="flex flex-wrap gap-2 mt-3">
        <button type="button" class="btn btn-secondary small-btn" @click="loadSamples">{{ $t('Load examples') }}</button>
        <button type="button" class="btn btn-secondary small-btn" :disabled="!rawUrls" @click="clearUrls">{{ $t('Clear list') }}</button>
      </div>
      <label class="block mt-3">
        <span class="text-sm text-toned">{{ $t('Expected keyword') }} <span class="text-tertiary">{{ $t('(optional, applied to all)') }}</span></span>
        <input v-model="keyword" type="text" maxlength="200" :aria-label="$t('Expected keyword')" class="input-field mt-1" />
      </label>
      <label class="block mt-3">
        <span class="text-sm text-toned">{{ $t('Expected HTTP status') }} <span class="text-tertiary">{{ $t('(optional, applied to all)') }}</span></span>
        <input v-model.number="expectedStatus" type="number" min="100" max="599" :aria-label="$t('Expected HTTP status')" placeholder="200" class="input-field mt-1 w-40" />
      </label>
      <div class="flex flex-wrap gap-3 mt-3">
        <label v-for="item in checkOptions" :key="item.id" class="flex items-center gap-1 text-sm text-toned">
          <input v-model="enabledChecks[item.id]" type="checkbox" :aria-label="$t('Enable {name} check', { name: item.id })" />
          {{ $t(item.label) }}
        </label>
      </div>
      <p v-if="batchError" role="alert" class="text-sm text-red-400 mt-3">
        {{ batchError }}
        <button type="button" class="underline ml-2" @click="lastRecheckRow ? recheckRow(lastRecheckRow) : run()">{{ $t('Try again') }}</button>
      </p>
      <div class="selection-bar">
        <button type="button" class="btn btn-primary" :disabled="combinedMode ? (combinedBusy || !urls.length) : (busy || !urls.length)"
          title="Ctrl/Cmd + Enter" @click="combinedMode ? runCombined() : run()">
          <template v-if="combinedMode">{{ combinedBusy ? $t('Running both…') : $t('Run audit & security') }}</template>
          <template v-else>{{ busy ? $t('Auditing {count} URLs…', { count: urls.length }) : $t('Audit {count} URLs', { count: urls.length || '' }) }}</template>
          <span class="text-xs opacity-70 ml-1">⌘/Ctrl + Enter</span>
        </button>
        <button v-if="!combinedMode" type="button" class="btn btn-secondary" :disabled="combinedBusy || !urls.length" :title="$t('Run website audit and security scan together')" @click="runCombinedAndFocus">
          {{ combinedBusy ? $t('Running both…') : $t('Run audit & security') }}
        </button>
        <button v-if="result" type="button" class="btn btn-secondary" @click="downloadCsv">{{ $t('Download CSV') }}</button>
        <span class="text-sm text-toned">{{ $t('Passive checks only · no pages are modified') }}</span>
      </div>
    </div>

    <!-- 網站比較：2–5 站、基準站、健檢＋被動安全掃描（P8-C1／C3／C7） -->
    <SiteAuditSiteCompare v-model:urls="compareUrls" />

    <div v-if="result" class="card card-body">
      <div class="flex flex-wrap items-center gap-3 mb-4">
        <h2 class="section-title !mb-0">{{ $t('Results') }}</h2>
        <span class="badge badge-success">{{ $t('{count} clean', { count: result.passed }) }}</span>
        <span class="badge badge-warning">{{ $t('{count} with findings', { count: result.failed }) }}</span>
        <span class="badge badge-danger">{{ $t('{count} errors', { count: result.errors }) }}</span>
      </div>
      <div class="flex flex-wrap items-center gap-2 mb-4">
        <input v-model="search" type="search" :aria-label="$t('Filter results by URL')" :placeholder="$t('Filter by URL…')" class="input-field filter-search" />
        <label class="flex items-center gap-1 text-sm text-toned">
          {{ $t('Sort') }}
          <CommonAppNativeSelect v-model="sortKey" :aria-label="$t('Sort results')" class="input-field filter-select">
            <option value="worst">{{ $t('Worst score first') }}</option>
            <option value="best">{{ $t('Best score first') }}</option>
            <option value="slowest">{{ $t('Slowest first') }}</option>
            <option value="input">{{ $t('Input order') }}</option>
          </CommonAppNativeSelect>
        </label>
        <label class="flex items-center gap-1 text-sm text-toned">
          {{ $t('Grade') }}
          <CommonAppNativeSelect v-model="gradeFilter" :aria-label="$t('Filter by grade')" class="input-field filter-select">
            <option value="all">{{ $t('All grades') }}</option>
            <option value="A">A</option>
            <option value="B">B</option>
            <option value="C">C</option>
            <option value="D">D</option>
            <option value="F">F</option>
            <option value="errors">{{ $t('Errors') }}</option>
          </CommonAppNativeSelect>
        </label>
        <label class="flex items-center gap-1 text-sm text-toned">
          <input v-model="onlyIssues" type="checkbox" :aria-label="$t('Only show URLs with findings')" />
          {{ $t('Only with findings') }}
        </label>
        <button type="button" class="btn btn-secondary small-btn" @click="copyAllSummary">
          {{ copiedKey === 'all' ? $t('Copied') : $t('Copy summary') }}
        </button>
        <button type="button" class="btn btn-secondary small-btn" :aria-label="$t('Copy audit link')" @click="copyAuditLink">
          {{ copiedKey === 'link' ? $t('Copied link') : $t('Copy link') }}
        </button>
        <button type="button" class="btn btn-secondary small-btn" :disabled="scheduling || !schedulableRows.length"
          :aria-label="$t('Schedule {count} monitors', { count: schedulableRows.length })" @click="scheduleAll">
          {{ scheduling ? $t('Scheduling…') : $t('Schedule all ({count})', { count: schedulableRows.length }) }}
        </button>
        <button type="button" class="btn btn-secondary small-btn" :disabled="!result.results.length"
          :aria-label="$t('Security scan these URLs')" @click="openInSecurityScan">{{ $t('Security scan these URLs →') }}</button>
      </div>
      <p v-if="scheduleNotice" role="status" class="text-sm text-emerald-400 mb-2">{{ scheduleNotice }}</p>
      <p v-if="recheckNotice" role="status" class="text-sm text-emerald-400 mb-2">{{ recheckNotice }}</p>
      <p v-if="scheduleError" role="alert" class="text-sm text-red-400 mb-2">{{ scheduleError }}</p>
      <p v-if="!result.results.length" class="text-sm text-secondary">{{ $t('No URLs were audited.') }}</p>
      <p v-else-if="!visibleRows.length" class="text-sm text-secondary">
        {{ $t('No rows match these filters.') }}
        <button type="button" class="underline ml-2" @click="resetFilters">{{ $t('Reset filters') }}</button>
      </p>
      <div v-else class="overflow-x-auto">
        <table class="table">
          <thead>
            <tr><th class="w-8"><span class="sr-only">{{ $t('Expand') }}</span></th><th>{{ $t('URL') }}</th><th>{{ $t('Score') }}</th><th>{{ $t('Grade') }}</th><th>{{ $t('Findings') }}</th><th>{{ $t('Time') }}</th></tr>
          </thead>
          <template v-for="row in visibleRows" :key="row.url">
            <tr class="cursor-pointer" :aria-expanded="expandedUrls.has(row.url)" @click="toggleRow(row.url)">
              <td class="text-tertiary">{{ expandedUrls.has(row.url) ? '▾' : '▸' }}</td>
              <td class="max-w-md truncate" :title="row.url">
                {{ row.url }}
                <span v-if="row.finalUrl && row.finalUrl !== row.url" class="block text-xs text-tertiary">→ {{ row.finalUrl }}</span>
              </td>
              <td>
                <div class="flex items-center gap-2">
                  <span>{{ row.score ?? '—' }}</span>
                  <span class="score-track"><span class="score-fill" :style="{ width: `${row.score ?? 0}%`, background: scoreColor(row.score) }"></span></span>
                </div>
              </td>
              <td><span class="badge" :class="gradeClass(row)">{{ row.grade || row.status }}</span></td>
              <td class="text-sm text-secondary">
                <span v-if="row.status === 'error'" class="text-red-400">{{ row.error }}</span>
                <span v-else-if="row.insights && (issueCount(row, 'error') || issueCount(row, 'warning'))" data-testid="batch-issue-counts"
                  :class="issueCount(row, 'error') ? 'text-red-400' : 'text-amber-500'">
                  {{ $t('{errors} errors · {warnings} warnings', { errors: issueCount(row, 'error'), warnings: issueCount(row, 'warning') }) }}
                </span>
                <span v-else-if="findingsOf(row).length">
                  {{ $t('{fail} fail · {warn} warn', { fail: findingsOf(row).filter(item => item.severity === 'fail').length, warn: findingsOf(row).filter(item => item.severity === 'warn').length }) }}
                </span>
                <span v-else class="text-emerald-400">{{ $t('No findings') }}</span>
              </td>
              <td class="text-sm text-tertiary">{{ row.durationMs }} ms<span v-if="row.ttfbMs != null" class="block text-xs" :title="$t('Time to first byte')" data-testid="batch-ttfb">TTFB {{ row.ttfbMs }} ms</span></td>
            </tr>
            <tr v-if="expandedUrls.has(row.url)">
              <td colspan="6" class="finding-cell">
                <div class="finding-panel">
                  <div v-if="row.status === 'error'" class="text-sm text-red-400">{{ $t('The audit could not complete: {error}', { error: row.error }) }}</div>
                  <template v-else>
                    <SiteAuditLabMetrics v-if="labResults[row.url]?.lab" :lab="labResults[row.url]!.lab!" class="mb-4" />
                    <p v-else-if="labResults[row.url]?.error" class="text-xs text-amber-500 mb-3">{{ $t('The real-browser measurement failed: {error}', { error: labResults[row.url]!.error }) }}</p>
                    <SiteAuditInsights v-if="row.insights" :insights="row.insights" class="mb-4" />
                    <div v-for="group in findingGroups(row)" :key="group.severity" class="mb-3">
                      <h4 class="text-sm font-semibold mb-1" :class="group.severity === 'fail' ? 'text-red-400' : 'text-amber-500'">
                        {{ $t(group.label) }} ({{ group.count }})
                      </h4>
                      <div v-for="category in group.categories" :key="category.category">
                        <p class="category-title">{{ $t(category.category) }}</p>
                        <div v-for="finding in category.items" :key="finding.id" class="finding-card">
                          <div class="flex flex-wrap items-center justify-between gap-2">
                            <span class="font-medium text-sm">{{ $t(finding.label) }}</span>
                            <button type="button" class="text-xs text-emerald-400 hover:underline" @click.stop="copyFinding(row, finding)">
                              {{ copiedKey === `${row.url}:${finding.id}` ? $t('Copied') : $t('Copy finding') }}
                            </button>
                          </div>
                          <p class="text-sm text-secondary mt-1">{{ localizeAuditSummary(finding.summary, t) }}</p>
                          <a v-if="finding.reference" :href="finding.reference.url" target="_blank" rel="noopener noreferrer"
                            class="text-xs text-emerald-400 hover:underline inline-block mt-1">↗ {{ finding.reference.label }}</a>
                          <details v-if="finding.detail?.length" class="mt-2">
                            <summary class="cursor-pointer text-xs text-toned">{{ $t('Evidence ({count})', { count: finding.detail.length }) }}</summary>
                            <ul class="text-xs text-secondary mt-1 pl-5 list-disc">
                              <li v-for="(line, index) in finding.detail" :key="index" class="break-all">{{ localizeAuditSummary(line, t) }}</li>
                            </ul>
                          </details>
                        </div>
                      </div>
                    </div>
                    <p v-if="!findingsOf(row).length" class="text-sm text-emerald-400">{{ $t('All enabled checks passed for this URL.') }}</p>
                    <div class="flex flex-wrap items-center gap-2 mt-1">
                      <button type="button" class="btn btn-secondary small-btn" :disabled="!!rechecking"
                        :aria-label="$t('Re-check {url}', { url: row.url })" @click.stop="recheckRow(row)">
                        {{ rechecking === row.url ? $t('Re-checking…') : $t('Re-check this URL') }}
                      </button>
                      <CommonAppNativeSelect v-model="rowLabDevice" class="select-field w-auto small-btn" data-testid="row-lab-device" :aria-label="$t('Device')" @click.stop>
                        <option value="desktop">{{ $t('Desktop') }}</option>
                        <option value="mobile">{{ $t('Mobile (4× CPU, slow 4G)') }}</option>
                      </CommonAppNativeSelect>
                      <button type="button" class="btn btn-secondary small-btn" :disabled="!!measuring" data-testid="row-lab"
                        :title="$t('Loads each page once in headless Chromium to measure LCP, CLS and TBT. Slower — about 5–15 seconds per site.')" @click.stop="measureRow(row)">
                        {{ measuring === row.url ? $t('Measuring…') : $t('Measure Core Web Vitals') }}
                      </button>
                      <button type="button" class="btn btn-secondary small-btn" @click.stop="copyRow(row)">{{ $t('Copy report summary') }}</button>
                      <button type="button" class="btn btn-secondary small-btn" :aria-label="$t('Use {url} as comparison baseline', { url: row.url })" @click.stop="setCompare('A', row.url)">{{ $t('Compare as baseline') }}</button>
                      <button type="button" class="btn btn-secondary small-btn" :aria-label="$t('Add {url} to comparison', { url: row.url })" @click.stop="setCompare('B', row.url)">{{ $t('Add to comparison') }}</button>
                      <button v-if="scheduled[row.url]" type="button" class="btn btn-secondary small-btn" @click.stop>
                        {{ $t('Scheduled ·') }} <NuxtLink :to="`/monitors/${scheduled[row.url]}`" class="underline">#{{ scheduled[row.url] }}</NuxtLink>
                      </button>
                      <button v-else type="button" class="btn btn-secondary small-btn" :disabled="scheduling"
                        :aria-label="$t('Schedule monitor for {url}', { url: row.url })" @click.stop="scheduleMonitor(row)">
                        {{ $t('Schedule monitor') }}
                      </button>
                      <NuxtLink :to="monitorFormLinkFor('site-audit', row.url)" class="btn btn-secondary small-btn" data-testid="schedule-in-form"
                        :title="$t('Open the monitor form with this URL to adjust the settings before creating it')" @click.stop>{{ $t('Adjust in the monitor form') }}</NuxtLink>
                      <span class="text-xs text-tertiary">{{ $t('Audits every 5 minutes; score threshold 60.') }}</span>
                    </div>
                  </template>
                </div>
              </td>
            </tr>
          </template>
        </table>
      </div>
      <p class="text-sm text-tertiary mt-2">
        {{ $t('Showing {shown} of {total} URLs · click a row to inspect findings and evidence · up to 3 URLs are probed in parallel.', { shown: visibleRows.length, total: result.results.length }) }}
      </p>
    </div>

    <div v-else-if="busy" class="card card-body" aria-live="polite">
      <div class="flex items-center gap-2 mb-3">
        <span class="inline-block w-3 h-3 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin"></span>
        <h2 class="section-title !mb-0">{{ $t('Auditing {count} URLs…', { count: pendingUrls.length }) }}</h2>
      </div>
      <p class="text-sm text-secondary mb-3">{{ $t('Requests are bounded (at most 3 in parallel). Each row settles when its audit completes.') }}</p>
      <ul>
        <li v-for="url in pendingUrls" :key="url" class="flex items-center gap-2 py-2 border-b border-default text-sm">
          <span class="badge badge-warning">{{ $t('Checking') }}</span>
          <span class="font-mono truncate" :title="url">{{ url }}</span>
        </li>
      </ul>
    </div>

    <div v-else class="card card-body text-center py-10">
      <div class="text-3xl mb-2" aria-hidden="true">🔎</div>
      <h2 class="section-title">{{ $t('No audit results yet') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Paste up to {max} URLs above, or load the sample list, then click Audit to see scores and findings.', { max: MAX_URLS }) }}</p>
      <button type="button" class="btn btn-secondary mt-4" @click="loadSamples">{{ $t('Load sample URLs') }}</button>
    </div>

    <div id="combined-audit" class="card card-body mb-6">
      <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h2 class="section-title !mb-0">{{ $t('Combined audit & security scan') }}</h2>
          <p class="text-sm text-secondary">{{ $t('Run both bounded checks on the same URLs and sort by the worst score.') }}</p>
        </div>
        <button type="button" class="btn btn-primary" :disabled="combinedBusy || !urls.length" @click="runCombined">
          {{ combinedBusy ? $t('Running both…') : $t('Run both ({count})', { count: urls.length }) }}
        </button>
      </div>
      <p v-if="combinedError" role="alert" class="text-sm text-red-400 mb-2">{{ combinedError }}</p>
      <template v-if="combined.length">
        <div class="overflow-x-auto">
          <table class="table">
            <thead><tr><th>{{ $t('URL') }}</th><th>{{ $t('Audit') }}</th><th>{{ $t('Security') }}</th><th>{{ $t('Risk') }}</th><th>{{ $t('Findings') }}</th><th>{{ $t('Worst') }}</th></tr></thead>
            <tbody>
              <tr v-for="row in combined" :key="row.url">
                <td class="max-w-md truncate" :title="row.url">{{ row.url }}</td>
                <td>{{ row.auditScore ?? '—' }} <span class="text-xs text-tertiary">{{ row.auditGrade || '' }}</span></td>
                <td>{{ row.scanScore ?? '—' }}</td>
                <td>{{ row.risk || '—' }}</td>
                <td>{{ row.findings }}</td>
                <td><span class="badge" :class="row.worst < 60 ? 'badge-danger' : row.worst < 80 ? 'badge-warning' : 'badge-success'">{{ row.worst }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="flex flex-wrap gap-2 mt-3">
          <button type="button" class="btn btn-secondary" @click="copyCombined">
            {{ copiedKey === 'combined' ? $t('Copied') : $t('Copy combined summary') }}
          </button>
          <button type="button" class="btn btn-secondary" :disabled="!combined.length" @click="downloadCombinedCsv">{{ $t('Download CSV') }}</button>
          <button type="button" class="btn btn-secondary" :disabled="!combined.length" @click="openSecurityFromCombined">{{ $t('Open security scan →') }}</button>
        </div>
      </template>
      <p v-else class="text-sm text-secondary">{{ $t('No combined run yet. Paste URLs above, then run both checks.') }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { localizeAuditSummary } from '~/utils/audit-summary'
import { buildWsaBody, monitorFormLinkFor } from '#shared/monitor-form-types'
definePageMeta({ middleware: ['auth'] })
const { t } = (useI18n as any)()
const route = useRoute()
const router = useRouter()

// Shared three-mode navigation: the current mode drives both the active tab and the main CTA.
const combinedMode = computed(() => route.query.combined === '1')
const sharedUrls = computed(() => {
  const value = route.query.urls
  return typeof value === 'string' && value.trim() ? value : ''
})
const auditNavLinks = computed(() => {
  const base = sharedUrls.value ? { urls: sharedUrls.value } : {}
  return [
    { key: 'audit', label: 'Website audit', to: { path: '/site-audit', query: { ...base } } },
    { key: 'security', label: 'Security scan', to: { path: '/security-scan', query: { ...base } } },
    { key: 'combined', label: 'Audit & security', to: { path: '/site-audit', query: { ...base, combined: '1' } } },
  ]
})
const activeMode = computed(() => {
  if (route.path === '/security-scan') return 'security'
  if (route.path === '/site-audit') return combinedMode.value ? 'combined' : 'audit'
  return ''
})

interface BatchFinding {
  id: string
  label: string
  category: string
  severity: 'fail' | 'warn'
  summary: string
  detail: string[]
  reference?: { label: string; url: string }
}
interface BatchRow {
  url: string
  status: 'ok' | 'error'
  score: number | null
  grade: string | null
  finalUrl: string | null
  durationMs: number
  ttfbMs?: number | null
  failedChecks: string[]
  error: string | null
  findings?: BatchFinding[]
  insights?: import('#shared/audit-insights').AuditInsights
}
interface BatchResult { results: BatchRow[]; passed: number; failed: number; errors: number }
interface UrlEntry { value: string; valid: boolean; reason: string }

const MAX_URLS = 20
// 範例：使用者的 eSIM 網站與兩個同類競品（批次健檢＋比較都用得到）
const SAMPLE_URLS = ['https://esim.226network.com/', 'https://www.airalo.com/', 'https://www.holafly.com/'].join('\n')

const rawUrls = ref('')
const keyword = ref('')
const expectedStatus = ref<number | null>(null)
const compareUrls = ref<string[]>(['', ''])
const busy = ref(false)
const batchError = ref('')
const result = ref<BatchResult | null>(null)

interface CombinedRow { url: string; auditScore: number | null; auditGrade: string | null; scanScore: number | null; risk: string | null; findings: number; worst: number }
const combined = ref<CombinedRow[]>([])
const combinedBusy = ref(false)
const combinedError = ref('')
const pendingUrls = ref<string[]>([])
const sortKey = ref<'worst' | 'best' | 'slowest' | 'input'>('worst')
const gradeFilter = ref('all')
const onlyIssues = ref(false)
const search = ref('')
const expandedUrls = ref(new Set<string>())
const copiedKey = ref('')
const scheduling = ref(false)
const scheduled = ref<Record<string, number>>({})
const scheduleNotice = ref('')
const scheduleError = ref('')
const rechecking = ref('')
const recheckNotice = ref('')
const lastRecheckRow = ref<BatchRow | null>(null)
const schedulableRows = computed(() => (result.value?.results || []).filter(row => row.status !== 'error' && !scheduled.value[row.url]))

const checkOptions = [
  { id: 'tls', label: 'TLS' }, { id: 'dns', label: 'DNS' }, { id: 'headers', label: 'Headers' },
  { id: 'meta', label: 'Metadata' }, { id: 'links', label: 'Links' }, { id: 'keyword', label: 'Keyword' }, { id: 'crawl', label: 'Robots & sitemap' },
] as const
const enabledChecks = ref<Record<string, boolean>>({ tls: true, dns: true, headers: true, meta: true, links: true, keyword: true, crawl: true })

const urlEntries = computed<UrlEntry[]>(() => {
  const lines = rawUrls.value.split(/[\s,]+/).map(value => value.trim()).filter(Boolean)
  const seen = new Set<string>()
  return lines.map(value => {
    let valid = false
    let reason = ''
    let key = value.toLowerCase()
    try {
      const parsed = new URL(value)
      key = parsed.href.toLowerCase().replace(/\/+$/, '')
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') reason = t('only http(s) URLs are supported')
      else if (!parsed.hostname) reason = t('missing hostname')
      else valid = true
    } catch { reason = t('invalid URL — include https://') }
    if (seen.has(key)) { valid = false; reason = t('duplicate URL') }
    else seen.add(key)
    return { value, valid, reason }
  })
})
const urls = computed(() => urlEntries.value.filter(entry => entry.valid).slice(0, MAX_URLS).map(entry => entry.value))
const invalidEntries = computed(() => urlEntries.value.filter(entry => !entry.valid))
const invalidSummary = computed(() => {
  const reasons = new Map<string, number>()
  for (const entry of invalidEntries.value) reasons.set(entry.reason, (reasons.get(entry.reason) || 0) + 1)
  return [...reasons].map(([reason, count]) => `${count} × ${reason}`).join('; ')
})
const overLimitCount = computed(() => Math.max(0, urlEntries.value.filter(entry => entry.valid).length - MAX_URLS))

const visibleRows = computed<BatchRow[]>(() => {
  let rows = [...(result.value?.results || [])]
  const query = search.value.trim().toLowerCase()
  if (query) rows = rows.filter(row => row.url.toLowerCase().includes(query))
  if (gradeFilter.value === 'errors') rows = rows.filter(row => row.status === 'error')
  else if (gradeFilter.value !== 'all') rows = rows.filter(row => row.grade === gradeFilter.value)
  if (onlyIssues.value) rows = rows.filter(row => row.status === 'error' || findingsOf(row).length > 0 || issueCount(row, 'error') + issueCount(row, 'warning') > 0)
  if (sortKey.value === 'worst') rows.sort((a, b) => (a.score ?? -1) - (b.score ?? -1))
  else if (sortKey.value === 'best') rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
  else if (sortKey.value === 'slowest') rows.sort((a, b) => b.durationMs - a.durationMs)
  return rows
})

function findingsOf(row: BatchRow): BatchFinding[] { return row.findings || [] }
/** 分類問題清單（insights）的錯誤／警告／提示數；舊報告沒有 insights 時回 0。 */
function issueCount(row: BatchRow, severity: 'error' | 'warning' | 'notice'): number {
  return (row.insights?.issues || []).filter(issue => issue.severity === severity).length
}
function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch { return false }
}

function findingGroups(row: BatchRow) {
  return ([
    { severity: 'fail' as const, label: 'Failures' },
    { severity: 'warn' as const, label: 'Warnings' },
  ]).map(group => {
    const matched = findingsOf(row).filter(finding => finding.severity === group.severity)
    const byCategory = new Map<string, BatchFinding[]>()
    for (const finding of matched) {
      const items = byCategory.get(finding.category) || []
      items.push(finding)
      byCategory.set(finding.category, items)
    }
    return {
      ...group, count: matched.length,
      categories: [...byCategory].map(([category, items]) => ({ category, items })),
    }
  }).filter(group => group.count > 0)
}

function gradeClass(row: BatchRow): string {
  if (row.status === 'error') return 'badge-danger'
  if (row.grade === 'A' || row.grade === 'B') return 'badge-success'
  if (row.grade === 'D' || row.grade === 'F') return 'badge-danger'
  return 'badge-warning'
}
function scoreColor(score: number | null): string {
  if (score === null) return 'var(--border-color)'
  if (score >= 90) return '#10b981'
  if (score >= 75) return '#a3e635'
  if (score >= 60) return '#f59e0b'
  return '#ef4444'
}
function toggleRow(url: string): void {
  if (expandedUrls.value.has(url)) expandedUrls.value.delete(url)
  else expandedUrls.value.add(url)
}
function resetFilters(): void {
  search.value = ''
  gradeFilter.value = 'all'
  onlyIssues.value = false
  sortKey.value = 'worst'
}
function loadSamples(): void { rawUrls.value = SAMPLE_URLS; batchError.value = '' }
function clearUrls(): void { rawUrls.value = ''; batchError.value = '' }

async function copyText(text: string, key: string): Promise<void> {
  if (!navigator.clipboard?.writeText) {
    batchError.value = t('Copy failed — clipboard access is unavailable in this browser context.')
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    copiedKey.value = key
  } catch {
    batchError.value = t('Copy failed — clipboard permission was denied.')
  }
}
function formatFinding(finding: BatchFinding): string {
  const lines = [`  [${finding.category}] ${finding.label}: ${finding.summary}`]
  if (finding.detail?.length) lines.push(...finding.detail.map(item => `    - ${item}`))
  if (finding.reference) lines.push(`    Reference: ${finding.reference.label} — ${finding.reference.url}`)
  return lines.join('\n')
}
function rowSummary(row: BatchRow): string {
  const lines = [`Site audit: ${row.url}`, `Score: ${row.score ?? '—'}/100 (${row.grade || row.status})`]
  if (row.status === 'error') lines.push(`Error: ${row.error}`)
  else {
    for (const group of findingGroups(row)) {
      lines.push(`${group.label}:`)
      for (const category of group.categories) lines.push(...category.items.map(formatFinding))
    }
    if (!findingsOf(row).length) lines.push('All enabled checks passed.')
  }
  return lines.join('\n')
}
function copyRow(row: BatchRow): void { void copyText(rowSummary(row), row.url) }
function copyFinding(row: BatchRow, finding: BatchFinding): void { void copyText(`${row.url}\n${formatFinding(finding)}`, `${row.url}:${finding.id}`) }
function copyAllSummary(): void {
  if (!result.value) return
  void copyText(result.value.results.map(rowSummary).join('\n\n'), 'all')
}

// L1：逐列在真瀏覽器量 Core Web Vitals（批次本身不量，太慢）
const labResults = ref<Record<string, { lab?: import('#shared/lab-metrics').LabMetrics; error?: string }>>({})
const measuring = ref('')
// C2：單站量測也可選手機（PageSpeed Insights 的 mobile／desktop 切換）
const rowLabDevice = ref<'desktop' | 'mobile'>('desktop')
async function measureRow(row: BatchRow): Promise<void> {
  if (measuring.value) return
  measuring.value = row.url
  try {
    const response = await $fetch<{ ok: boolean; data: { lab?: import('#shared/lab-metrics').LabMetrics; labError?: string } }>('/api/v1/site-audit', {
      method: 'POST', body: { url: row.url, lab: { device: rowLabDevice.value }, checks: { links: false, crawl: false } },
    })
    labResults.value = { ...labResults.value, [row.url]: response.data.lab ? { lab: response.data.lab } : { error: response.data.labError || t('No result') } }
  } catch (caught: any) {
    labResults.value = { ...labResults.value, [row.url]: { error: caught?.data?.message || caught?.message || t('No result') } }
  } finally {
    measuring.value = ''
  }
}

async function recheckRow(row: BatchRow): Promise<void> {
  if (rechecking.value || !result.value) return
  lastRecheckRow.value = row
  rechecking.value = row.url
  recheckNotice.value = ''
  batchError.value = ''
  try {
    const response = await $fetch<{ ok: boolean; data: BatchRow }>('/api/v1/site-audit/recheck', {
      method: 'POST',
      body: {
        url: row.url,
        checks: Object.fromEntries(checkOptions.map(option => [option.id, enabledChecks.value[option.id] !== false])),
        ...(keyword.value.trim() ? { keyword: keyword.value.trim() } : {}),
        ...(Number.isInteger(expectedStatus.value) && Number(expectedStatus.value) >= 100 && Number(expectedStatus.value) <= 599
          ? { expectedStatus: Number(expectedStatus.value) } : {}),
      },
    })
    const index = result.value.results.findIndex(item => item.url === row.url)
    if (index >= 0) result.value.results[index] = response.data
    recheckNotice.value = t('Re-checked {url} · score {score}.', { url: row.url, score: response.data.score ?? '—' })
  } catch (caught: any) {
    batchError.value = caught?.data?.message || caught?.message || t('Could not re-check this URL.')
  } finally {
    rechecking.value = ''
  }
}

function scheduleConfig(): string {
  return JSON.stringify({
    minScore: 60,
    checks: Object.fromEntries(checkOptions.map(option => [option.id, enabledChecks.value[option.id] !== false])),
    ...(keyword.value.trim() ? { keyword: keyword.value.trim() } : {}),
    ...(Number.isInteger(expectedStatus.value) && Number(expectedStatus.value) >= 100 && Number(expectedStatus.value) <= 599
      ? { expectedStatus: Number(expectedStatus.value) } : {}),
  })
}

function schedulePayload(row: BatchRow) {
  let host = row.url
  try { host = new URL(row.url).hostname } catch { /* keep raw URL as name */ }
  // Website Security audit：健檢設定＋被動安全掃描（預設門檻），每天一次
  return {
    name: `Website Security audit · ${host}`,
    type: 'website-security-audit',
    url: row.url,
    // WSA 設定的唯一組法（與監控表單共用）：shared/monitor-form-types.ts
    body: buildWsaBody({ url: row.url, audit: JSON.parse(scheduleConfig()), security: { minScore: 60 } }),
    interval: 86400,
  }
}

async function scheduleMonitor(row: BatchRow): Promise<void> {
  if (scheduling.value || scheduled.value[row.url] || row.status === 'error') return
  scheduling.value = true
  scheduleError.value = ''
  try {
    const response = await $fetch<{ ok: boolean; data: { id: number } }>('/api/v1/monitors', {
      method: 'POST', body: schedulePayload(row),
    })
    const id = response.data?.id
    if (id) {
      scheduled.value = { ...scheduled.value, [row.url]: id }
      scheduleNotice.value = t('Scheduled monitor #{id} for {url}.', { id, url: row.url })
    }
  } catch (caught: any) {
    scheduleError.value = caught?.data?.message || caught?.message || t('Could not schedule the monitor.')
  } finally {
    scheduling.value = false
  }
}

async function scheduleAll(): Promise<void> {
  if (scheduling.value || !schedulableRows.value.length) return
  scheduling.value = true
  scheduleError.value = ''
  scheduleNotice.value = ''
  let created = 0
  try {
    for (const row of schedulableRows.value) {
      const response = await $fetch<{ ok: boolean; data: { id: number } }>('/api/v1/monitors', {
        method: 'POST', body: schedulePayload(row),
      })
      const id = response.data?.id
      if (id) { scheduled.value = { ...scheduled.value, [row.url]: id }; created++ }
    }
    scheduleNotice.value = t('Scheduled {count} monitor(s) — each audits every 5 minutes.', { count: created })
  } catch (caught: any) {
    scheduleError.value = caught?.data?.message || caught?.message || t('Could not schedule all monitors.')
    if (created) scheduleNotice.value = t('Scheduled {count} monitor(s) before the error.', { count: created })
  } finally {
    scheduling.value = false
  }
}

function onRunShortcut(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    if (combinedMode.value) void runCombined()
    else void run()
  }
}
async function runCombined(): Promise<void> {
  if (!urls.value.length || combinedBusy.value) return
  combinedBusy.value = true
  combinedError.value = ''
  combined.value = []
  try {
    const [audit, scan] = await Promise.all([
      $fetch<{ ok: boolean; data: BatchResult }>('/api/v1/site-audit/batch', {
        method: 'POST',
        body: {
          urls: urls.value,
          checks: Object.fromEntries(checkOptions.map(option => [option.id, enabledChecks.value[option.id] !== false])),
          ...(keyword.value.trim() ? { keyword: keyword.value.trim() } : {}),
          ...(Number.isInteger(expectedStatus.value) && Number(expectedStatus.value) >= 100 && Number(expectedStatus.value) <= 599 ? { expectedStatus: Number(expectedStatus.value) } : {}),
        },
      }),
      $fetch<{ ok: boolean; data: { results: Array<{ url: string; score: number | null; grade: string | null; riskLevel: string | null; findings: number; error: string | null }> } }>('/api/v1/security-scan/batch', {
        method: 'POST', body: { urls: urls.value },
      }),
    ])
    const scanByUrl = new Map((scan.data?.results || []).map(row => [row.url, row]))
    const rows: CombinedRow[] = (audit.data?.results || []).map(row => {
      const sec = scanByUrl.get(row.url)
      const auditScore = row.score ?? 0
      const scanScore = sec?.score ?? 0
      return {
        url: row.url, auditScore: row.score, auditGrade: row.grade,
        scanScore: sec?.score ?? null, risk: sec?.riskLevel || sec?.error || null,
        findings: (findingsOf(row).length) + (sec?.findings || 0),
        worst: Math.min(auditScore, scanScore),
      }
    })
    rows.sort((a, b) => a.worst - b.worst)
    combined.value = rows
  } catch (caught: any) {
    combinedError.value = caught?.data?.message || caught?.message || t('Combined run failed.')
  } finally { combinedBusy.value = false }
}

function copyCombined(): void {
  if (!combined.value.length) return
  const lines = combined.value.map(row => `${row.url} · audit ${row.auditScore ?? '—'} (${row.auditGrade || '—'}) · security ${row.scanScore ?? '—'} · ${row.risk || '—'} · ${row.findings} findings · worst ${row.worst}`)
  copiedKey.value = ''
  void copyText(lines.join('\n'), 'combined')
}

function downloadCombinedCsv(): void {
  if (!combined.value.length) return
  const lines = [
    ['url', 'auditScore', 'auditGrade', 'scanScore', 'risk', 'findings', 'worst'].join(','),
    ...combined.value.map(row => [
      csvCell(row.url), csvCell(row.auditScore), csvCell(row.auditGrade),
      csvCell(row.scanScore), csvCell(row.risk), csvCell(row.findings), csvCell(row.worst),
    ].join(',')),
  ]
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `site-audit-combined-${Date.now()}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}

function openSecurityFromCombined(): void {
  if (!combined.value.length) return
  void router.push({ path: '/security-scan', query: { urls: combined.value.map(row => row.url).join('\n') } })
}

function focusCombined(): void {
  const target = document.getElementById('combined-audit')
  target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function runCombinedAndFocus(): Promise<void> {
  await runCombined()
  focusCombined()
}

async function copyAuditLink(): Promise<void> {
  if (!urls.value.length) return
  const query = `urls=${encodeURIComponent(urls.value.join('\n'))}${combinedMode.value ? '&combined=1' : ''}`
  const link = `${location.origin}/site-audit?${query}`
  try {
    await navigator.clipboard.writeText(link)
    copiedKey.value = 'link'
  } catch { copiedKey.value = '' }
}

function openInSecurityScan(): void {
  if (!result.value?.results.length) return
  const urls = result.value.results.map(row => row.url).join('\n')
  void router.push({ path: '/security-scan', query: { urls } })
}

onMounted(() => {
  window.addEventListener('keydown', onRunShortcut)
  const shared = route.query.urls
  if (typeof shared === 'string' && shared.trim()) rawUrls.value = shared.slice(0, 20000)
  if (combinedMode.value) {
    nextTick(() => focusCombined())
  }
})
// Same-page query changes (e.g. switching to/from combined mode) also need to focus.
// Not immediate, so a direct ?combined=1 load only scrolls once (from onMounted).
watch(() => route.query.combined, value => {
  if (value === '1') nextTick(() => focusCombined())
})
onUnmounted(() => window.removeEventListener('keydown', onRunShortcut))

async function run(): Promise<void> {
  if (!urls.value.length || busy.value) return
  busy.value = true
  batchError.value = ''
  result.value = null
  pendingUrls.value = [...urls.value]
  expandedUrls.value = new Set()
  copiedKey.value = ''
  scheduled.value = {}
  scheduleNotice.value = ''
  scheduleError.value = ''
  recheckNotice.value = ''
  rechecking.value = ''
  lastRecheckRow.value = null
  try {
    const response = await $fetch<{ ok: boolean; data: BatchResult }>('/api/v1/site-audit/batch', {
      method: 'POST',
      body: {
        urls: urls.value,
        ...(keyword.value.trim() ? { keyword: keyword.value.trim() } : {}),
        checks: Object.fromEntries(checkOptions.map(option => [option.id, enabledChecks.value[option.id] !== false])),
        ...(Number.isInteger(expectedStatus.value) && Number(expectedStatus.value) >= 100 && Number(expectedStatus.value) <= 599 ? { expectedStatus: Number(expectedStatus.value) } : {}),
      },
    })
    result.value = response.data
  } catch (caught: any) {
    batchError.value = caught?.data?.message || caught?.message || t('Batch audit failed.')
  } finally {
    busy.value = false
    pendingUrls.value = []
  }
}

// 批次結果的「設為基準／加入比較」：基準放第 1 格，其餘放第一個空格或附加（最多 5 站）
function setCompare(side: 'A' | 'B', url: string): void {
  const list = [...compareUrls.value]
  if (side === 'A') list[0] = url
  else if (!list.includes(url)) {
    const empty = list.findIndex((value, index) => index > 0 && !value.trim())
    if (empty >= 0) list[empty] = url
    else if (list.length < 5) list.push(url)
    else list[list.length - 1] = url
  }
  compareUrls.value = list
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}
function downloadCsv(): void {
  if (!result.value) return
  const lines = [
    ['url', 'status', 'score', 'grade', 'findings', 'durationMs', 'ttfbMs', 'failCount', 'warnCount', 'references',
      'performanceScore', 'seoScore', 'securityScore', 'bestPracticesScore', 'issueErrors', 'issueWarnings', 'issueNotices'].join(','),
    ...result.value.results.map(row => [
      csvCell(row.url), csvCell(row.status), csvCell(row.score), csvCell(row.grade),
      csvCell(row.error || findingsOf(row).map(finding => `${finding.severity}:${finding.id}`).join(' ') || row.failedChecks.join(' ')),
      csvCell(row.durationMs), csvCell(row.ttfbMs ?? ''),
      csvCell(findingsOf(row).filter(finding => finding.severity === 'fail').length),
      csvCell(findingsOf(row).filter(finding => finding.severity === 'warn').length),
      csvCell(findingsOf(row).map(finding => finding.reference?.url).filter(Boolean).join(' ')),
      csvCell(row.insights?.categories.performance.score ?? ''), csvCell(row.insights?.categories.seo.score ?? ''),
      csvCell(row.insights?.categories.security.score ?? ''), csvCell(row.insights?.categories.bestPractices.score ?? ''),
      csvCell(row.insights ? issueCount(row, 'error') : ''), csvCell(row.insights ? issueCount(row, 'warning') : ''), csvCell(row.insights ? issueCount(row, 'notice') : ''),
    ].join(',')),
  ]
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `site-audit-bulk-${Date.now()}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}
</script>

<style scoped>
.small-btn { padding: 0.25rem 0.75rem; font-size: 0.8rem; min-height: 32px; }
@media (max-width: 640px) {
  .filter-search, .filter-select { width: 100%; }
}
.filter-search { width: 14rem !important; }
.filter-select { width: auto !important; }
.selection-bar {
  position: sticky;
  bottom: 1rem;
  z-index: 5;
  margin-top: 1rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border: 1px solid var(--border-color);
  border-radius: 0.75rem;
  background: var(--bg-secondary);
  box-shadow: 0 12px 28px -10px var(--shadow-color);
}
.score-track {
  display: inline-block;
  width: 72px;
  height: 6px;
  border-radius: 999px;
  background: var(--border-color);
  overflow: hidden;
}
.score-fill { display: block; height: 100%; border-radius: 999px; }
.finding-cell { padding: 0 !important; }
.finding-panel { padding: 0.75rem 1rem; background: var(--bg-secondary); }
.category-title { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-tertiary); margin-top: 0.75rem; }
.finding-card { border: 1px solid var(--border-color); border-radius: 0.5rem; padding: 0.75rem; margin-top: 0.5rem; }
</style>
