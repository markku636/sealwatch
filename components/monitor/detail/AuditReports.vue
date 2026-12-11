<template>
  <!-- Site audit：最近 20 次去敏感健檢報告 -->
  <section id="audit" class="section-card space-y-4 scroll-mt-24" data-testid="audit-reports-panel">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h3 class="section-title !mb-0">{{ $t('Website audit reports') }}</h3>
      <div class="flex flex-wrap gap-2">
        <button v-if="canEdit" type="button" class="btn btn-secondary text-sm px-3 py-1.5" :disabled="running" :title="$t('detailTrialButtonHint')" data-testid="audit-run-now" @click="runNow">
          <UIcon name="i-heroicons-beaker" class="w-4 h-4 mr-1" />{{ running ? $t('Running…') : $t('Run audit now') }}
        </button>
        <button type="button" class="btn btn-secondary text-sm px-3 py-1.5" :disabled="loading" :aria-label="$t('Refresh')" @click="emit('refresh')">
          <UIcon name="i-heroicons-arrow-path" class="w-4 h-4" :class="{ 'animate-spin': loading }" /><span class="hidden sm:inline ml-1">{{ $t('Refresh') }}</span>
        </button>
      </div>
    </div>
    <MonitorDetailTrialResult v-if="trial || trialError" :result="trial" :error="trialError" />
    <p v-if="loading && !reports.length" class="text-sm text-secondary">{{ $t('Loading…') }}</p>
    <MonitorDetailReportEmpty
      v-else-if="!reports.length"
      :monitor="monitor" :title="$t('detailAuditEmptyTitle')" :last-check-at="lastCheckAt" :can-edit="canEdit" :checking-now="checkingNow"
      @check-now="emit('check-now')" @resume="emit('resume')"
    />
    <div v-for="(item, index) in reports" :key="item.id" class="border border-gray-200 dark:border-gray-700 rounded-lg p-3 sm:p-4 text-sm" :data-latest="index === 0 ? 'true' : undefined">
      <div class="flex flex-wrap items-center gap-3 justify-between">
        <div class="flex flex-wrap items-center gap-2">
          <span v-if="index === 0" class="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">{{ $t('detailLatestReport') }}</span>
          <span class="font-semibold text-base text-gray-900 dark:text-gray-100 tabular-nums">{{ item.score }}/100</span>
          <span v-if="delta(index) !== null" class="text-xs" :class="delta(index)! >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'">
            {{ delta(index)! >= 0 ? '▲' : '▼' }} {{ Math.abs(delta(index)!) }}
          </span>
          <span class="badge" :class="gradeBadgeClass(item.grade)">{{ item.grade }}</span>
          <span class="text-secondary">{{ format(item.checkedAt) }}</span>
        </div>
        <button type="button" class="text-sm link" @click="download(item)">{{ $t('Download JSON') }}</button>
      </div>
      <!-- 與上一份比較（P8-C9） -->
      <div v-if="changes(index)" class="mt-2 text-xs report-diff" data-testid="audit-report-diff">
        <template v-if="diffIsEmpty(changes(index))">{{ $t('No check changed since the previous report.') }}</template>
        <template v-else>
          <p v-if="changes(index)!.regressed.length" class="text-red-500">
            ▼ {{ $t('Got worse') }}: <span v-for="(change, i) in changes(index)!.regressed" :key="change.id">{{ i ? $t(', ') : '' }}{{ change.label }} ({{ change.from }} → {{ change.to }})</span>
          </p>
          <p v-if="changes(index)!.improved.length" class="text-emerald-500">
            ▲ {{ $t('Improved') }}: <span v-for="(change, i) in changes(index)!.improved" :key="change.id">{{ i ? $t(', ') : '' }}{{ change.label }} ({{ change.from }} → {{ change.to }})</span>
          </p>
        </template>
      </div>
      <!-- 分類問題清單與上一份比較：新出現／已解決的問題、分類分數升降 -->
      <div v-if="insightChanges(index) && !diffIsEmpty(insightChanges(index))" class="mt-2 text-xs report-diff" data-testid="audit-insight-diff">
        <p v-if="insightChanges(index)!.scores.length">
          {{ $t('Category scores') }}:
          <span v-for="(change, i) in insightChanges(index)!.scores" :key="change.category" :class="change.to >= change.from ? 'text-emerald-500' : 'text-red-500'">{{ i ? $t(', ') : '' }}{{ $t(insightCategoryLabel(change.category)) }} {{ change.from }} → {{ change.to }}</span>
        </p>
        <p v-if="insightChanges(index)!.added.length" class="text-red-500">
          ▼ {{ $t('New issues') }}: <span v-for="(issue, i) in insightChanges(index)!.added" :key="issue.id">{{ i ? $t(', ') : '' }}{{ $t(issue.title) }}</span>
        </p>
        <p v-if="insightChanges(index)!.resolved.length" class="text-emerald-500">
          ▲ {{ $t('Resolved') }}: <span v-for="(issue, i) in insightChanges(index)!.resolved" :key="issue.id">{{ i ? $t(', ') : '' }}{{ $t(issue.title) }}</span>
        </p>
      </div>
      <!-- 最新一份展開分類分數＋問題清單；較舊的只放分數卡 -->
      <SiteAuditInsights v-if="item.report?.insights" :insights="item.report.insights" :compact="index > 0" class="mt-3" />
      <details class="mt-2">
        <summary class="cursor-pointer text-secondary">{{ $t('Checks ({count})', { count: item.report?.checks?.length || 0 }) }}</summary>
        <ul class="mt-2 space-y-1">
          <li v-for="check in item.report?.checks || []" :key="check.id" class="flex flex-wrap gap-2">
            <span class="font-medium">{{ $t(check.label) }}</span>
            <span class="text-tertiary">{{ statusLabel(check.status) }}</span>
            <span class="text-secondary">{{ localizeAuditSummary(check.summary, t) }}</span>
          </li>
        </ul>
      </details>
    </div>
  </section>
</template>

<script setup lang="ts">
import { localizeAuditSummary } from '~/utils/audit-summary'
import { gradeBadgeClass } from '~/utils/security-overview-ui'
import { diffAuditChecks, diffInsights, diffIsEmpty } from '~/utils/report-diff'
import { parseTrialResult, partTrialBody, type TrialSummary } from '~/utils/monitor-detail'

const props = defineProps<{
  monitor: any
  reports: any[]
  loading: boolean
  canEdit: boolean
  checkingNow: boolean
  lastCheckAt: string | null
}>()
const emit = defineEmits<{ (e: 'refresh' | 'check-now' | 'resume'): void }>()
const { t } = (useI18n as any)()
const { format } = useDisplayTimezone()

const running = ref(false)
const trial = ref<TrialSummary | null>(null)
const trialError = ref('')
async function runNow(): Promise<void> {
  if (running.value) return
  running.value = true
  trial.value = null
  trialError.value = ''
  try {
    const res = await $fetch<any>('/api/v1/monitors/test', { method: 'POST', body: partTrialBody(props.monitor, 'audit') })
    trial.value = parseTrialResult(res?.data)
  } catch (error: any) {
    trialError.value = error?.data?.message || error?.message || t('Audit failed.')
  } finally {
    running.value = false
  }
}

function changes(index: number) {
  return diffAuditChecks(props.reports[index]?.report, props.reports[index + 1]?.report)
}
function insightChanges(index: number) {
  return diffInsights(props.reports[index]?.report, props.reports[index + 1]?.report)
}
function delta(index: number): number | null {
  const current = props.reports[index], previous = props.reports[index + 1]
  if (!current || !previous || typeof current.score !== 'number' || typeof previous.score !== 'number') return null
  return current.score - previous.score
}
const insightCategoryLabel = (category: string): string => ({ performance: 'Performance', seo: 'SEO', security: 'Security', bestPractices: 'Best practices' } as Record<string, string>)[category] || category
function statusLabel(status: string): string {
  return ({ pass: t('PASS'), warn: t('WARN'), fail: t('FAIL'), skip: t('N/A') } as Record<string, string>)[status] || status
}
function download(item: any): void {
  const blob = new Blob([JSON.stringify(item.report ?? item, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `audit-${props.monitor.id}-${item.id}.json`
  anchor.click()
  URL.revokeObjectURL(url)
}
</script>
