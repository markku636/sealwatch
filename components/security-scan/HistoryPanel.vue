<template>
  <section id="scan-history" class="card card-body mb-6 scroll-mt-24 min-w-0" data-testid="security-history-panel">
    <div class="mb-4">
      <h2 class="section-title !mb-1">{{ $t('Scan history') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Compare scheduled security-scan runs: score trend, risk changes and new or resolved findings.') }}</p>
    </div>

    <!-- 監控（名稱可能很長）佔滿剩下的寬度，排程固定寬；手機上各佔一列 -->
    <div v-if="historyMonitors.length" class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_13rem] mb-4" data-testid="history-controls">
      <label class="block min-w-0 text-sm text-toned">{{ $t('Monitor') }}
        <CommonAppNativeSelect v-model.number="historyMonitorId" :aria-label="$t('Security scan monitor')" class="input-field mt-1 text-sm" :title="selectedHistoryMonitor ? `${selectedHistoryMonitor.name} · #${selectedHistoryMonitor.id}` : undefined">
          <option v-for="monitor in historyMonitors" :key="monitor.id" :value="monitor.id">{{ monitor.name }} · #{{ monitor.id }}</option>
        </CommonAppNativeSelect>
      </label>
      <label class="block min-w-0 text-sm text-toned">
        <span class="flex items-center gap-2">{{ $t('Schedule') }}<span v-if="historyScheduleBusy" class="text-xs text-tertiary">{{ $t('Saving…') }}</span></span>
        <CommonAppNativeSelect
          :key="`${historyMonitorId}-${historyReloadToken}`"
          :model-value="selectedHistoryMonitor?.active ? Number(selectedHistoryMonitor.interval) : 0"
          :disabled="historyScheduleBusy"
          :aria-label="$t('Monitor schedule')"
          class="input-field mt-1 text-sm"
          @change="changeHistorySchedule"
        >
          <option :value="0">{{ $t('Off (manual only)') }}</option>
          <option :value="300">{{ $t('Every 5 minutes') }}</option>
          <option :value="900">{{ $t('Every 15 minutes') }}</option>
          <option :value="3600">{{ $t('Every hour') }}</option>
          <option :value="86400">{{ $t('Once a day') }}</option>
          <option v-if="selectedHistoryMonitor?.active && !STANDARD_SCAN_INTERVALS.includes(Number(selectedHistoryMonitor.interval))" :value="selectedHistoryMonitor.interval">
            {{ $t('Current (every {seconds}s)', { seconds: selectedHistoryMonitor.interval }) }}
          </option>
        </CommonAppNativeSelect>
      </label>
    </div>

    <p v-if="historyLoading" class="text-sm text-secondary">{{ $t('Loading scan history…') }}</p>
    <p v-else-if="historyError" role="alert" class="text-sm text-red-500 dark:text-red-400 break-words">{{ historyError }}</p>
    <div v-else-if="!historyMonitors.length" class="text-sm text-secondary" data-testid="security-history-empty">
      <p>{{ $t('No scheduled security-scan monitors yet. Run a scan above and use “Schedule” to start recording history.') }}</p>
      <NuxtLink to="/monitors/add?type=security-scan" class="link inline-block mt-1">{{ $t('Create a Website Security audit monitor') }}</NuxtLink>
    </div>
    <p v-else-if="!history.length" class="text-sm text-secondary">{{ $t('No reports recorded for this monitor yet.') }}</p>
    <template v-else>
      <!-- 比較的兩份報告＋匯出：桌機一排，手機各自一列 -->
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end mb-3" data-testid="history-compare-controls">
        <label class="block min-w-0 text-sm text-toned">{{ $t('Older') }}
          <CommonAppNativeSelect v-model="historyA" :aria-label="$t('Older scan report')" class="input-field mt-1 text-sm">
            <option v-for="row in history" :key="row.id" :value="row.id">{{ formatScanTime(row.checkedAt) }} · {{ row.score ?? '—' }}</option>
          </CommonAppNativeSelect>
        </label>
        <label class="block min-w-0 text-sm text-toned">{{ $t('Newer') }}
          <CommonAppNativeSelect v-model="historyB" :aria-label="$t('Newer scan report')" class="input-field mt-1 text-sm">
            <option v-for="row in history" :key="row.id" :value="row.id">{{ formatScanTime(row.checkedAt) }} · {{ row.score ?? '—' }}</option>
          </CommonAppNativeSelect>
        </label>
        <div class="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-1">
          <button type="button" class="btn btn-secondary btn-sm" @click="copyHistorySummary">{{ $t('Copy history summary') }}</button>
          <button type="button" class="btn btn-secondary btn-sm" @click="downloadHistoryCsv">{{ $t('Download CSV') }}</button>
          <span v-if="historyCopied" role="status" class="text-xs text-emerald-600 dark:text-emerald-400">{{ $t('Copied') }}</span>
        </div>
      </div>

      <p v-if="historyA === historyB" class="text-sm text-secondary">{{ $t('Pick two different reports to compare.') }}</p>
      <div v-else class="history-compare rounded-lg p-3 mb-1 text-sm" data-testid="history-compare">
        <dl class="grid grid-cols-3 gap-2">
          <div class="min-w-0">
            <dt class="text-xs text-tertiary">{{ $t('Score') }}</dt>
            <dd class="tabular-nums">
              {{ selectedHistoryA?.score ?? '—' }} → <strong>{{ selectedHistoryB?.score ?? '—' }}</strong>
              <span v-if="historyScoreDelta !== null" :class="historyScoreDelta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500 dark:text-red-400'">
                ({{ historyScoreDelta > 0 ? '+' : '' }}{{ historyScoreDelta }})
              </span>
            </dd>
          </div>
          <div class="min-w-0">
            <dt class="text-xs text-tertiary">{{ $t('Risk') }}</dt>
            <dd>{{ selectedHistoryA?.riskLevel || '—' }} → {{ selectedHistoryB?.riskLevel || '—' }}</dd>
          </div>
          <div class="min-w-0">
            <dt class="text-xs text-tertiary">{{ $t('Findings') }}</dt>
            <dd class="tabular-nums">{{ selectedHistoryA?.findingCount ?? '—' }} → {{ selectedHistoryB?.findingCount ?? '—' }}</dd>
          </div>
        </dl>
        <!-- 規則 key 常是很長、沒有空白的字串：逐項換行顯示，必要時在任意位置斷行 -->
        <div class="mt-3 grid gap-3 sm:grid-cols-2">
          <div class="min-w-0" data-testid="history-new-findings">
            <p class="text-red-600 dark:text-red-400 font-medium">{{ $t('New findings: {list}', { list: historyNew.length ? '' : $t('none') }) }}</p>
            <ul v-if="historyNew.length" class="mt-1 space-y-0.5">
              <li v-for="key in historyNew" :key="key" class="font-mono text-xs break-all text-red-600 dark:text-red-400">{{ key }}</li>
            </ul>
          </div>
          <div class="min-w-0" data-testid="history-resolved-findings">
            <p class="text-emerald-600 dark:text-emerald-400 font-medium">{{ $t('Resolved findings: {list}', { list: historyResolved.length ? '' : $t('none') }) }}</p>
            <ul v-if="historyResolved.length" class="mt-1 space-y-0.5">
              <li v-for="key in historyResolved" :key="key" class="font-mono text-xs break-all text-emerald-600 dark:text-emerald-400">{{ key }}</li>
            </ul>
          </div>
        </div>
      </div>

      <div class="table-scroll mt-3">
        <table class="table text-sm" data-testid="security-history-table">
          <thead><tr><th>{{ $t('Time') }}</th><th class="text-right">{{ $t('Score') }}</th><th>{{ $t('Grade') }}</th><th>{{ $t('Risk') }}</th><th class="text-right">{{ $t('Findings') }}</th></tr></thead>
          <tbody>
            <tr v-for="row in history" :key="row.id">
              <td>{{ formatScanTime(row.checkedAt) }}</td>
              <td class="text-right tabular-nums">{{ row.score ?? '—' }}</td>
              <td>{{ row.grade || '—' }}</td>
              <td>{{ row.riskLevel || '—' }}</td>
              <td class="text-right tabular-nums">{{ row.findingCount ?? '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { loadSecurityHistoryMonitors, type MonitorListPage } from '~/utils/security-history-monitors'

// /security-scan 的「掃描歷史」：選監控、改排程、比較兩份報告。從頁面抽出（行為不變），頁面排程後呼叫 reload()。
const { t } = (useI18n as any)()
const route = useRoute()
const { current: currentWorkspace, canEdit: canEditWorkspace } = useWorkspace()

interface ScanHistoryRow {
  id: string; checkedAt: string; score: number | null; grade: string | null
  riskLevel: string | null; findingCount: number | null; report: any
}
interface HistoryMonitorRow { id: number; name: string; active: boolean; interval: number }
const STANDARD_SCAN_INTERVALS: number[] = [0, 300, 900, 3600, 86400]
const historyMonitors = ref<HistoryMonitorRow[]>([])
const historyMonitorId = ref<number | null>(null)
const historyScheduleBusy = ref(false)
// Remount the schedule select after a reload so a rejected PUT cannot linger.
const historyReloadToken = ref(0)
const selectedHistoryMonitor = computed(() => historyMonitors.value.find(monitor => monitor.id === historyMonitorId.value) || null)
const history = ref<ScanHistoryRow[]>([])
const historyLoading = ref(false)
const historyError = ref('')
const historyA = ref('')
const historyB = ref('')
const selectedHistoryA = computed(() => history.value.find(row => row.id === historyA.value) || null)
const selectedHistoryB = computed(() => history.value.find(row => row.id === historyB.value) || null)
const historyScoreDelta = computed(() => {
  const a = selectedHistoryA.value?.score, b = selectedHistoryB.value?.score
  return a === null || a === undefined || b === null || b === undefined ? null : b - a
})
function scanFindingKeys(row: ScanHistoryRow | null): string[] {
  const findings = Array.isArray(row?.report?.findings) ? row.report.findings : []
  return findings.map((finding: any) => String(finding.rule || finding.id || finding.title || ''))
}
const historyNew = computed(() => {
  const before = new Set(scanFindingKeys(selectedHistoryA.value))
  return scanFindingKeys(selectedHistoryB.value).filter(key => key && !before.has(key))
})
const historyResolved = computed(() => {
  const after = new Set(scanFindingKeys(selectedHistoryB.value))
  return scanFindingKeys(selectedHistoryA.value).filter(key => key && !after.has(key))
})
function formatScanTime(value: string): string {
  const time = new Date(value)
  return Number.isNaN(time.getTime()) ? value : time.toLocaleString()
}
function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}
const historyCopied = ref(false)
function historySummaryLines(): string[] {
  const lines = [`Security scan history · ${historyMonitors.value.find(m => m.id === historyMonitorId.value)?.name || ''}`]
  for (const row of history.value) {
    lines.push(`${formatScanTime(row.checkedAt)} · ${row.score ?? '—'} (${row.grade || '—'}) · ${row.riskLevel || '—'} · ${row.findingCount ?? '—'} findings`)
  }
  if (selectedHistoryA.value && selectedHistoryB.value) {
    lines.push(`Compared ${formatScanTime(selectedHistoryA.value.checkedAt)} → ${formatScanTime(selectedHistoryB.value.checkedAt)}`,
      `New: ${historyNew.value.join(', ') || 'none'} · Resolved: ${historyResolved.value.join(', ') || 'none'}`)
  }
  return lines
}
async function copyHistorySummary(): Promise<void> {
  try {
    await navigator.clipboard.writeText(historySummaryLines().join('\n'))
    historyCopied.value = true
  } catch { historyCopied.value = false }
}
function downloadHistoryCsv(): void {
  if (!history.value.length) return
  const lines = [
    ['checkedAt', 'score', 'grade', 'risk', 'findings'].join(','),
    ...history.value.map(row => [row.checkedAt, row.score, row.grade, row.riskLevel, row.findingCount].map(csvCell).join(',')),
  ]
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const link = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = link
  anchor.download = `security-scan-history-${Date.now()}.csv`
  anchor.click()
  URL.revokeObjectURL(link)
}
async function loadHistory(): Promise<void> {
  if (!historyMonitorId.value) return
  historyLoading.value = true
  historyError.value = ''
  historyCopied.value = false
  try {
    const response = await $fetch<{ data: ScanHistoryRow[] }>(`/api/v1/monitors/${historyMonitorId.value}/security-reports`, { query: { limit: 10 } })
    history.value = response.data || []
    if (history.value.length >= 2) {
      historyB.value = history.value[0]!.id
      historyA.value = history.value[1]!.id
    } else {
      historyA.value = ''
      historyB.value = history.value[0]?.id || ''
    }
  } catch (caught: any) {
    history.value = []
    historyError.value = caught?.data?.message || caught?.message || t('Could not load scan history.')
  } finally { historyLoading.value = false }
}
async function loadHistoryMonitors(): Promise<void> {
  try {
    // 依型別查詢並翻完所有頁（列表 API 預設只回 100 筆）；editor 另讀設定，排除沒開安全掃描的合併監控
    historyMonitors.value = await loadSecurityHistoryMonitors({
      fetchPage: query => $fetch<MonitorListPage>('/api/v1/monitors', { query }),
      ...(canEditWorkspace.value ? {
        fetchBody: async (id: number) => (await $fetch<{ data?: { body?: string | null } }>(`/api/v1/monitors/${id}`)).data?.body,
      } : {}),
    })
    if (historyMonitorId.value && !historyMonitors.value.some(monitor => monitor.id === historyMonitorId.value)) historyMonitorId.value = null
    // 從監控詳情「在安全掃描頁開啟歷史」帶 ?monitorId= 過來：第一次載入時預選那個監控
    const requested = Number(route.query.monitorId)
    if (!historyMonitorId.value && Number.isSafeInteger(requested) && historyMonitors.value.some(monitor => monitor.id === requested)) historyMonitorId.value = requested
    if (historyMonitors.value.length && !historyMonitorId.value) historyMonitorId.value = historyMonitors.value[0]!.id
    await loadHistory()
  } catch { historyMonitors.value = [] }
  finally { historyReloadToken.value++ }
}
watch(historyMonitorId, () => { void loadHistory() })
// 編輯者才讀得到監控設定（用來排除沒開安全掃描的合併監控）：等工作區角色載入後再列監控，
// 否則第一次載入時 canEdit 還是 false，會把該排除的監控列進來
onMounted(() => {
  if (currentWorkspace.value) { void loadHistoryMonitors(); return }
  const stop = watch(currentWorkspace, value => {
    if (!value) return
    stop()
    void loadHistoryMonitors()
  })
})

async function changeHistorySchedule(event: Event): Promise<void> {
  const monitor = selectedHistoryMonitor.value
  const interval = Number((event.target as HTMLSelectElement).value)
  if (!monitor || historyScheduleBusy.value || !Number.isFinite(interval)) return
  const current = monitor.active ? Number(monitor.interval) : 0
  if (interval === current) return
  historyScheduleBusy.value = true
  let failure = ''
  try {
    // Off means active=false only; the backend rejects interval=0.
    const body: Record<string, unknown> = interval === 0 ? { active: false } : { active: true, interval }
    await $fetch(`/api/v1/monitors/${monitor.id}`, { method: 'PUT', body })
    historyError.value = ''
  } catch (caught: any) {
    failure = caught?.data?.message || caught?.message || t('Could not update monitor schedule.')
  } finally {
    historyScheduleBusy.value = false
  }
  await loadHistoryMonitors()
  if (failure) historyError.value = failure
}

defineExpose({ reload: loadHistoryMonitors })
</script>

<style scoped>
.history-compare { border: 1px solid var(--border-color); background: var(--bg-primary); }
.btn { white-space: nowrap; }
.btn-sm { padding: 0.3rem 0.75rem; font-size: 0.8125rem; min-height: 2rem; }
.table-scroll { overflow-x: auto; max-width: 100%; border: 1px solid var(--border-color); border-radius: 0.5rem; }
.table-scroll .table { margin: 0; }
.table-scroll th { white-space: nowrap; }
.table-scroll td { white-space: nowrap; }
</style>
