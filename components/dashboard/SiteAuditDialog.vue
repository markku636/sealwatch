<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    role="dialog" aria-modal="true" :aria-label="$t('Website audit')" @click.self="close">
    <div class="card w-full max-w-3xl p-6 max-h-[90vh] overflow-y-auto">
      <div class="flex items-start justify-between gap-4 mb-5">
        <div>
          <h2 class="text-lg font-semibold text-highlighted">{{ $t('Website audit') }}</h2>
          <p class="text-sm text-toned mt-1">{{ $t('One-shot checks: HTTP, TLS, DNS, security headers, metadata and local links.') }}</p>
        </div>
        <button type="button" class="text-toned hover:text-highlighted text-xl leading-none" :aria-label="$t('Close')" @click="close">&times;</button>
      </div>

      <form class="space-y-3" @submit.prevent="run">
        <label class="block">
          <span class="text-sm text-toned">{{ $t('Website URL') }}</span>
          <input v-model="url" type="url" inputmode="url" required maxlength="8192" autofocus
            placeholder="https://esim.226network.com/" :aria-label="$t('Audit URL')" class="input-field mt-1" />
          <button type="button" class="text-xs underline text-toned mt-1" data-testid="audit-dialog-example" @click="url = 'https://esim.226network.com/'">{{ $t('Use example') }}: esim.226network.com</button>
        </label>
        <label class="block">
          <span class="text-sm text-toned">{{ $t('Expected keyword') }} <span class="text-tertiary">{{ $t('(optional)') }}</span></span>
          <input v-model="keyword" type="text" maxlength="200" :aria-label="$t('Expected keyword')"
            placeholder="Welcome" class="input-field mt-1" />
        </label>
        <div class="flex flex-wrap gap-3">
          <label v-for="item in checkOptions" :key="item.id" class="flex items-center gap-1 text-sm text-toned">
            <input v-model="enabledChecks[item.id]" type="checkbox" :aria-label="$t('Enable {name} check', { name: item.id })" />
            {{ $t(item.label) }}
          </label>
        </div>
        <label class="flex items-center gap-2 text-sm text-toned" :title="$t('Loads each page once in headless Chromium to measure LCP, CLS and TBT. Slower — about 5–15 seconds per site.')">
          <input v-model="measureLab" type="checkbox" data-testid="audit-lab" /> {{ $t('Measure Core Web Vitals in a real browser') }}
        </label>
        <label class="block">
          <span class="text-sm text-toned">{{ $t('Expected HTTP status') }} <span class="text-tertiary">{{ $t('(optional, e.g. 404 for an API)') }}</span></span>
          <input v-model.number="expectedStatus" type="number" min="100" max="599" :aria-label="$t('Expected HTTP status')"
            placeholder="200" class="input-field mt-1 w-40" />
        </label>
        <label class="block">
          <span class="text-sm text-toned">{{ $t('Schedule threshold') }} <span class="text-tertiary">{{ $t('(0–100, default 60)') }}</span></span>
          <input v-model.number="minScore" type="number" min="0" max="100" :aria-label="$t('Minimum score')"
            class="input-field mt-1 w-40" />
        </label>
        <p class="text-xs text-tertiary" data-testid="threshold-note">{{ $t('The threshold uses the overall score. Category scores (performance, SEO, security, best practices) are shown for guidance and do not decide UP or DOWN.') }}</p>
        <p v-if="error" role="alert" class="text-sm text-red-400">{{ error }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <button type="button" class="btn btn-secondary" @click="close">{{ $t('Close') }}</button>
          <button type="button" class="btn btn-secondary" :disabled="busy || !url" @click="schedule">
            {{ $t('Schedule (daily)') }}
          </button>
          <button type="submit" class="btn btn-primary" :disabled="busy || !url">
            {{ busy ? $t('Auditing…') : $t('Run audit') }}
          </button>
        </div>
      </form>

      <div v-if="report" class="mt-6 border-t border-divider pt-5">
        <div class="flex flex-wrap items-center gap-4 mb-4">
          <!-- 與安全掃描同一種分數環（Lighthouse 式） -->
          <div class="audit-gauge" :style="{ '--gauge-value': `${report.score * 3.6}deg`, '--gauge-color': gaugeColor }" data-testid="audit-score"
            role="img" :aria-label="$t('Audit score {score} out of 100, grade {grade}', { score: report.score, grade: report.grade })">
            <div class="audit-gauge-inner"><strong :class="scoreColor">{{ report.score }}</strong><span>/ 100</span></div>
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="badge text-sm px-2.5" :class="scoreColor">{{ report.grade }}</span>
              <span v-for="status in (['pass', 'warn', 'fail'] as const)" :key="status" class="badge" :class="badgeClass(status)">{{ statusLabel(status) }} {{ statusCounts[status] }}</span>
            </div>
            <div class="text-sm text-toned truncate mt-1" :title="report.finalUrl">{{ report.finalUrl }}</div>
            <div class="text-xs text-tertiary">{{ report.durationMs }} ms · {{ formatTime(report.checkedAt) }}</div>
          </div>
        </div>
        <SiteAuditLabMetrics v-if="report.lab" :lab="report.lab" class="mb-4" />
        <p v-else-if="report.labError" class="text-xs text-amber-500 mb-3">{{ $t('The real-browser measurement failed: {error}', { error: report.labError }) }}</p>
        <SiteAuditInsights v-if="report.insights" :insights="report.insights" class="mb-4" />
        <div class="grid gap-2 sm:grid-cols-2">
          <div v-for="check in sortedChecks" :key="check.id" class="audit-check" :class="`audit-check-${check.status}`">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-medium text-highlighted">{{ $t(check.label) }}</span>
              <span class="badge" :class="badgeClass(check.status)">{{ statusLabel(check.status) }}</span>
            </div>
            <p class="text-sm text-toned mt-1">{{ localizeAuditSummary(check.summary, t) }}</p>
            <ul v-if="check.detail?.length" class="mt-1 space-y-0.5 text-xs text-tertiary">
              <li v-for="(line, index) in check.detail" :key="index" class="truncate" :title="line">· {{ localizeAuditSummary(line, t) }}</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import dayjs from 'dayjs'
import { localizeAuditSummary } from '~/utils/audit-summary'

interface AuditCheckView { id: string; label: string; status: string; summary: string; detail?: string[] }
interface AuditReportView {
  url: string
  finalUrl: string
  checkedAt: string
  durationMs: number
  score: number
  grade: string
  checks: AuditCheckView[]
  insights?: import('#shared/audit-insights').AuditInsights
  lab?: import('#shared/lab-metrics').LabMetrics
  labError?: string
}

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ (event: 'close'): void }>()

const { t } = (useI18n as any)()
const toast = useToast()
const url = ref('')
const keyword = ref('')
const minScore = ref(60)
const expectedStatus = ref<number | null>(null)
const checkOptions = [
  { id: 'tls', label: 'TLS' }, { id: 'dns', label: 'DNS' }, { id: 'headers', label: 'Headers' },
  { id: 'meta', label: 'Metadata' }, { id: 'links', label: 'Links' }, { id: 'keyword', label: 'Keyword' }, { id: 'crawl', label: 'Robots & sitemap' },
] as const
const measureLab = ref(false)
const enabledChecks = ref<Record<string, boolean>>({ tls: true, dns: true, headers: true, meta: true, links: true, keyword: true, crawl: true })
const busy = ref(false)
const error = ref('')
const report = ref<AuditReportView | null>(null)

watch(() => props.open, value => {
  if (!value) return
  url.value = ''
  keyword.value = ''
  minScore.value = 60
  expectedStatus.value = null
  enabledChecks.value = { tls: true, dns: true, headers: true, meta: true, links: true, keyword: true, crawl: true }
  error.value = ''
  report.value = null
  busy.value = false
})

function close(): void {
  if (!busy.value) emit('close')
}

function checksConfig(): Record<string, boolean> {
  return Object.fromEntries(checkOptions.map(option => [option.id, enabledChecks.value[option.id] !== false]))
}
function statusConfig(): { expectedStatus?: number } {
  const value = Number(expectedStatus.value)
  return Number.isInteger(value) && value >= 100 && value <= 599 ? { expectedStatus: value } : {}
}

async function run(): Promise<void> {
  if (!url.value || busy.value) return
  busy.value = true
  error.value = ''
  report.value = null
  try {
    const response = await $fetch<{ ok: boolean; data: AuditReportView }>('/api/v1/site-audit', {
      method: 'POST',
      body: { url: url.value.trim(), ...(keyword.value.trim() ? { keyword: keyword.value.trim() } : {}), checks: checksConfig(), ...statusConfig(), ...(measureLab.value ? { lab: true } : {}) },
    })
    report.value = response.data
  } catch (caught: any) {
    error.value = caught?.data?.message || caught?.message || t('Audit failed.')
  } finally {
    busy.value = false
  }
}

async function schedule(): Promise<void> {
  if (!url.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const config = { url: url.value.trim(), ...(keyword.value.trim() ? { keyword: keyword.value.trim() } : {}), checks: checksConfig(), ...statusConfig(), minScore: Math.max(0, Math.min(100, Number(minScore.value) || 60)) }
    let name = url.value.trim()
    try { name = new URL(name).hostname.replace(/^www\./, '') } catch { /* keep raw input */ }
    await $fetch('/api/v1/monitors', {
      method: 'POST',
      body: { name: `Website Security audit · ${name.slice(0, 160)}`, type: 'website-security-audit', url: url.value.trim(), body: JSON.stringify({ url: url.value.trim(), audit: (({ url: _url, ...audit }) => audit)(config), security: { minScore: 60 } }), interval: 86400, timeout: 30, method: 'GET', active: true },
    })
    toast.add({ title: t('Audit scheduled'), description: t('Runs once a day; score becomes the monitor heartbeat.'), color: 'success' })
    emit('close')
  } catch (caught: any) {
    error.value = caught?.data?.message || caught?.message || t('Could not schedule audit.')
  } finally {
    busy.value = false
  }
}

function statusLabel(status: string): string {
  return { pass: t('PASS'), warn: t('WARN'), fail: t('FAIL'), skip: t('N/A') }[status] || status.toUpperCase()
}
function badgeClass(status: string): string {
  return {
    pass: 'badge-success', warn: 'badge-warning', fail: 'badge-danger', skip: 'bg-gray-700 text-gray-400',
  }[status] || ''
}
// 有問題的檢查排前面：失敗 → 警告 → 通過 → 略過
const sortedChecks = computed(() => {
  const order: Record<string, number> = { fail: 0, warn: 1, pass: 2, skip: 3 }
  return [...(report.value?.checks || [])].sort((a, b) => (order[a.status] ?? 4) - (order[b.status] ?? 4))
})
const statusCounts = computed(() => {
  const counts: Record<string, number> = { pass: 0, warn: 0, fail: 0 }
  for (const check of report.value?.checks || []) if (check.status in counts) counts[check.status]!++
  return counts
})
const gaugeColor = computed(() => {
  const score = report.value?.score ?? 0
  return score >= 90 ? '#10b981' : score >= 60 ? '#f59e0b' : '#ef4444'
})
const scoreColor = computed(() => {
  const score = report.value?.score ?? 0
  return score >= 90 ? 'text-emerald-500' : score >= 60 ? 'text-amber-500' : 'text-red-500'
})
function formatTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : dayjs(date).format('YYYY-MM-DD HH:mm:ss')
}
</script>

<style scoped>
.audit-gauge { width: 88px; height: 88px; flex: none; border-radius: 50%; display: grid; place-items: center;
  background: conic-gradient(var(--gauge-color) var(--gauge-value), var(--bg-tertiary, #eef2f8) 0); }
.audit-gauge-inner { width: 70px; height: 70px; border-radius: 50%; background: var(--bg-card, #fff); display: grid; place-content: center; text-align: center; }
.audit-gauge-inner strong { font-size: 1.5rem; line-height: 1; }
.audit-gauge-inner span { font-size: .7rem; color: var(--text-muted, #94a3b8); }
.audit-check { border: 1px solid var(--border-color); border-left-width: 4px; border-radius: 0.5rem; padding: 0.6rem 0.75rem; background: var(--bg-card); }
.audit-check-pass { border-left-color: #10b981; }
.audit-check-warn { border-left-color: #f59e0b; }
.audit-check-fail { border-left-color: #ef4444; }
.audit-check-skip { border-left-color: var(--border-color); opacity: 0.75; }
</style>
