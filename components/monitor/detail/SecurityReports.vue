<template>
  <!-- Security scan：最近 20 次去敏感弱點報告 -->
  <section id="security" class="section-card space-y-4 scroll-mt-24" data-testid="security-reports-panel">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 class="section-title !mb-0">{{ $t('Security scan reports') }}</h3>
        <NuxtLink :to="`/security-scan?monitorId=${monitor.id}#scan-history`" class="text-sm link" data-testid="security-open-history">{{ $t('Open history in Security scan') }}</NuxtLink>
      </div>
      <div class="flex flex-wrap gap-2">
        <button v-if="canEdit" type="button" class="btn btn-secondary text-sm px-3 py-1.5" :disabled="running" :title="$t('detailTrialButtonHint')" data-testid="security-run-now" @click="runNow">
          <UIcon name="i-heroicons-beaker" class="w-4 h-4 mr-1" />{{ running ? $t('Running…') : $t('Run scan now') }}
        </button>
        <button type="button" class="btn btn-secondary text-sm px-3 py-1.5" :disabled="loading" :aria-label="$t('Refresh')" @click="emit('refresh')">
          <UIcon name="i-heroicons-arrow-path" class="w-4 h-4" :class="{ 'animate-spin': loading }" /><span class="hidden sm:inline ml-1">{{ $t('Refresh') }}</span>
        </button>
      </div>
    </div>
    <MonitorDetailTrialResult v-if="trial || trialError" :result="trial" :error="trialError" />
    <p v-if="ownershipNotice" role="status" class="text-sm text-amber-600 dark:text-amber-400" data-testid="security-ownership-notice">{{ ownershipNotice }}</p>
    <p v-if="loading && !reports.length" class="text-sm text-secondary">{{ $t('Loading…') }}</p>
    <MonitorDetailReportEmpty
      v-else-if="!reports.length"
      :monitor="monitor" :title="$t('detailSecurityEmptyTitle')" :last-check-at="lastCheckAt" :can-edit="canEdit" :checking-now="checkingNow" :compact="compactEmpty"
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
          <span v-if="item.riskLevel" class="badge" :class="severityBadgeClass(item.riskLevel)">{{ $t(riskLabelKey(item.riskLevel)) }}</span>
          <span class="text-secondary">{{ format(item.checkedAt) }}</span>
        </div>
        <button type="button" class="text-sm link" @click="download(item)">{{ $t('Download JSON') }}</button>
      </div>
      <!-- 與上一份比較（P8-C9）：新出現、已修好、嚴重度變化 -->
      <div v-if="changes(index)" class="mt-2 text-xs report-diff" data-testid="security-report-diff">
        <template v-if="diffIsEmpty(changes(index))">{{ $t('No finding changed since the previous report.') }}</template>
        <template v-else>
          <p v-if="changes(index)!.added.length" class="text-red-500">
            ＋ {{ $t('{count} new', { count: changes(index)!.added.length }) }}: <span v-for="(f, i) in changes(index)!.added" :key="f.rule + i">{{ i ? $t(', ') : '' }}[{{ $t(riskLabelKey(f.severity)) }}] {{ findingTitle(f) }}</span>
          </p>
          <p v-if="changes(index)!.escalated.length" class="text-red-500">
            ▲ {{ $t('More severe') }}: <span v-for="(f, i) in changes(index)!.escalated" :key="f.rule + i">{{ i ? $t(', ') : '' }}{{ findingTitle(f) }} ({{ $t(riskLabelKey(f.from)) }} → {{ $t(riskLabelKey(f.severity)) }})</span>
          </p>
          <p v-if="changes(index)!.fixed.length" class="text-emerald-500">
            ✓ {{ $t('{count} fixed', { count: changes(index)!.fixed.length }) }}: <span v-for="(f, i) in changes(index)!.fixed" :key="f.rule + i">{{ i ? $t(', ') : '' }}[{{ $t(riskLabelKey(f.severity)) }}] {{ findingTitle(f) }}</span>
          </p>
          <p v-if="changes(index)!.reduced.length" class="text-emerald-500">
            ▼ {{ $t('Less severe') }}: <span v-for="(f, i) in changes(index)!.reduced" :key="f.rule + i">{{ i ? $t(', ') : '' }}{{ findingTitle(f) }} ({{ $t(riskLabelKey(f.from)) }} → {{ $t(riskLabelKey(f.severity)) }})</span>
          </p>
        </template>
      </div>
      <!-- 最新一份直接列出發現（嚴重度、位置、可展開的修正建議）；較舊的只留分數＋差異，發現收合 -->
      <MonitorSecurityReportFindings v-if="index === 0" :report="item.report" />
      <details v-else class="mt-2">
        <summary class="cursor-pointer text-secondary">{{ $t('Findings ({count})', { count: item.report?.findings?.length || 0 }) }}</summary>
        <ul class="mt-2 space-y-1">
          <li v-for="finding in item.report?.findings || []" :key="finding.key" class="flex flex-wrap gap-2">
            <span class="badge" :class="severityBadgeClass(finding.severity)">{{ $t(riskLabelKey(finding.severity)) }}</span>
            <span class="font-medium">{{ findingTitle(finding) }}</span>
            <span class="text-secondary">{{ findingDetail(finding) }}</span>
          </li>
        </ul>
      </details>
    </div>
    <!-- 跨報告的發現追蹤：放在最新發現之後（先看這次掃到什麼，再看歷來處理狀態） -->
    <div class="border-t border-gray-200 dark:border-gray-700 pt-4">
      <MonitorSecurityFindingLifecycle :monitor-id="monitor.id" :can-edit="canEdit" :refresh-key="String(reports[0]?.id || '')" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { gradeBadgeClass, riskLabelKey, severityBadgeClass } from '~/utils/security-overview-ui'
import { diffFindings, diffIsEmpty } from '~/utils/report-diff'
import { parseTrialResult, partTrialBody, type TrialSummary } from '~/utils/monitor-detail'

const props = defineProps<{
  monitor: any
  reports: any[]
  loading: boolean
  canEdit: boolean
  checkingNow: boolean
  lastCheckAt: string | null
  /** 健檢面板已顯示完整空狀態時為 true */
  compactEmpty?: boolean
}>()
const emit = defineEmits<{ (e: 'refresh' | 'check-now' | 'resume'): void }>()
const { t } = (useI18n as any)()
const { format } = useDisplayTimezone()
const { findingTitle, findingDetail } = useFindingText()

// I5：最新一份排程報告略過路徑探測的原因（擁有權未驗證／驗證已到期）
const ownershipNotice = computed(() => {
  const warnings: unknown[] = Array.isArray(props.reports[0]?.report?.warnings) ? props.reports[0].report.warnings : []
  const has = (code: string): boolean => warnings.some(warning => typeof warning === 'string' && warning.startsWith(code))
  if (has('OWNERSHIP_EXPIRED')) return t('Ownership verification expired: path probes are skipped until you get a new verification code on the security scan page.')
  if (has('OWNERSHIP_UNVERIFIED')) return t('Ownership not verified: path probes were skipped and this run used a passive scan.')
  return ''
})

const running = ref(false)
const trial = ref<TrialSummary | null>(null)
const trialError = ref('')
async function runNow(): Promise<void> {
  if (running.value) return
  running.value = true
  trial.value = null
  trialError.value = ''
  try {
    const res = await $fetch<any>('/api/v1/monitors/test', { method: 'POST', body: partTrialBody(props.monitor, 'security') })
    trial.value = parseTrialResult(res?.data)
    emit('refresh')
  } catch (error: any) {
    trialError.value = error?.data?.message || error?.message || t('Scan failed.')
  } finally {
    running.value = false
  }
}

function changes(index: number) {
  return diffFindings(props.reports[index]?.report, props.reports[index + 1]?.report)
}
function delta(index: number): number | null {
  const current = props.reports[index], previous = props.reports[index + 1]
  if (!current || !previous || typeof current.score !== 'number' || typeof previous.score !== 'number') return null
  return current.score - previous.score
}
function download(item: any): void {
  const blob = new Blob([JSON.stringify(item.report ?? item, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `security-${props.monitor.id}-${item.id}.json`
  anchor.click()
  URL.revokeObjectURL(url)
}
</script>
