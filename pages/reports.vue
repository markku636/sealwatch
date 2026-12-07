<script setup lang="ts">
definePageMeta({ middleware: ['auth'] })
const { t } = (useI18n as any)()
import { sortReportRows, reportSummary, reportTrendSummary, groupReportRows, filterReportRows, reportFocusCounts, uptimeDelta, uptimeDeltaClass, pingDeltaClass, uptimeColorClass, uptimeBarClass, type ReportRow, type ReportSortKey, type ReportSortDirection, type ReportFocus } from '~/utils/report-sort'
import { matchReportRows } from '~/utils/report-search'
import { filterReportStatus, reportStatusCounts, statusBadgeTone, type ReportStatus } from '~/utils/report-sort'
import { reportFreshness, freshnessSortValue } from '~/utils/report-freshness'
import { errorBudgetMinutes, errorBudgetTone } from '~/utils/report-sort'
import { parseReportColumns, serializeReportColumns, toggleReportColumn, normalizeReportColumns, REPORT_COLUMNS, type ReportColumn } from '~/utils/report-columns'
import { getMonitorTypeMeta } from '~/utils/monitor-type-meta'
const selectedColumns = ref<ReportColumn[]>([])
const visibleColumns = computed(() => REPORT_COLUMNS.filter(key =>
  selectedColumns.value.includes(key) && (key !== 'compare' && key !== 'pingDelta' || comparePeriod.value !== 'none')))
function toggleColumn(key:ReportColumn) {
  selectedColumns.value = normalizeReportColumns(toggleReportColumn(selectedColumns.value, key), comparePeriod.value !== 'none')
}
const columnDefs = [
  {key:'name', label:'Monitor', csv:'Monitor', sort:'name'}, {key:'group', label:'Group', csv:'Group'},
  {key:'status', label:'Current status', csv:'Current status'}, {key:'checked', label:'Last checked', csv:'Last checked', sort:'lastCheckedAt'},
  {key:'type', label:'Type', csv:'Type'}, {key:'uptime', label:'Uptime', csv:'Uptime', sort:'uptimeValue'},
  {key:'ping', label:'Avg response', csv:'Avg response (ms)', sort:'avgPing'},
  {key:'pingDelta', label:'Response change', csv:'Response change (ms)', sort:'pingDelta'},
  {key:'budget', label:'Budget left', csv:'Budget left (min)', sort:'errorBudgetMinutes'}, {key:'downtime', label:'Downtime', csv:'Downtime', sort:'downtimeMinutes'},
  {key:'checks', label:'Checks (up/total)', csv:'Checks (up/total)', sort:'checksUp'}, {key:'coverage', label:'Coverage', csv:'Coverage', sort:'coverageValue'},
  {key:'compare', label:'Change', csv:'Change', sort:'uptimeDelta'},
] as ReadonlyArray<{key: ReportColumn; label: string; csv: string; sort?: ReportSortKey}>
function columnMeta(key:ReportColumn) { return columnDefs.find(def => def.key === key)! }
function pingSuffix(row:any) { return ['website-security-audit','site-audit','security-scan'].includes(row.type) ? '/100' : 'ms' }
function cellText(row:any, key:ReportColumn) {
  if (key === 'name') return row.name
  if (key === 'group') return row.groupName || t('Ungrouped')
  if (key === 'status') return row.viewStatus || 'pending'
  if (key === 'checked') return String(row.lastCheckedAt || '')
  if (key === 'type') return row.type
  if (key === 'uptime') return row.uptime
  if (key === 'ping') return row.avgPing === null || row.avgPing === undefined ? '' : String(row.avgPing)
  if (key === 'pingDelta') return row.pingDelta === null || row.pingDelta === undefined ? '' : `${row.pingDelta > 0 ? '+' : ''}${row.pingDelta}`
  if (key === 'budget') return row.errorBudgetMinutes === null || row.errorBudgetMinutes === undefined ? '' : String(row.errorBudgetMinutes)
  if (key === 'downtime') return row.downtime
  if (key === 'checks') return row.checks
  if (key === 'coverage') return row.coverage
  return row.uptimeDelta === null || row.uptimeDelta === undefined ? '—' : `${row.uptimeDelta > 0 ? '+' : ''}${row.uptimeDelta.toFixed(2)}`
}
import { parseReportView, serializeReportView, REPORT_VIEW_DEFAULTS } from '~/utils/report-view-state'
const route = useRoute(), router = useRouter()
const initialView = parseReportView(route.query as Record<string, unknown>)
selectedColumns.value = parseReportColumns(initialView.cols)
let syncingQuery = false
function currentReportQuery() {
  return serializeReportView({
    period: period.value, group: groupFilter.value, sla: slaTarget.value,
    compare: comparePeriod.value, limit: limit.value, focus: focus.value,
    status: statusFilter.value, q: search.value, sort: sortKey.value, dir: sortDir.value,
    page: reportPage.value,
    cols: serializeReportColumns(selectedColumns.value),
  }, route.query as Record<string, unknown>)
}
onMounted(() => {
  watch([period, groupFilter, slaTarget, comparePeriod, limit, focus, statusFilter, search, sortKey, sortDir, selectedColumns, reportPage], () => {
    if (syncingQuery || !import.meta.client) return
    void router.replace({query:currentReportQuery()})
  }, {immediate:true})
})
function clearGroupFilter() { groupFilter.value = 'all' }
function clearEmptyFilters() {
  if (searchTimer) clearTimeout(searchTimer)
  searchInput.value = ''; search.value = ''
  statusFilter.value = 'all'; focus.value = 'all'
}
function resetView() {
  syncingQuery = true
  Object.assign(initialView, REPORT_VIEW_DEFAULTS)
  period.value = '30d'; groupFilter.value = 'all'; slaTarget.value = 99
  comparePeriod.value = 'none'; limit.value = 200; focus.value = 'all'
  statusFilter.value = 'all'; searchInput.value = ''; search.value = ''
  sortKey.value = 'uptimeValue'; sortDir.value = 'asc'; selectedColumns.value = [...REPORT_COLUMNS]; reportPage.value = 1
  void router.replace({query:{}}).finally(() => { syncingQuery = false })
}
const reportNow = ref<number|null>(null)
let freshnessTimer:ReturnType<typeof setInterval>|undefined
onMounted(() => {
  reportNow.value = Date.now()
  freshnessTimer = setInterval(() => { reportNow.value = Date.now() }, 30000)
})
onUnmounted(() => { if (freshnessTimer) clearInterval(freshnessTimer) })
const { flat: groupFlat, load: loadGroups } = useMonitorGroups()

const periods = [
  { value: '24h', label: 'Last 24 hours' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '1y', label: 'Last year' },
] as const
const period = ref<(typeof periods)[number]['value']>(initialView.period)
const limit = ref(initialView.limit)
const search = ref(initialView.q), searchInput = ref(initialView.q)
let searchTimer:ReturnType<typeof setTimeout>|undefined
watch(searchInput, value => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { search.value = value.trim() }, 300)
})
onUnmounted(() => { if (searchTimer) clearTimeout(searchTimer) })
onUnmounted(() => { loadSeq++; loadAbort?.abort() })
const loading = ref(true)
const lastUpdatedAt = ref<string | null>(null)
const truncated = ref(false)
const rows = ref<any[]>([])
const error = ref('')
const slaTarget = ref(initialView.sla)
const statusFilter = ref<ReportStatus>(initialView.status)
const statusCounts = computed(() => reportStatusCounts(searchedRows.value as ReportRow[]))
const focus = ref<ReportFocus>(initialView.focus)
// Recompute on SLA/period changes so the budget column, over-budget focus and CSV
// always agree with the colours without another request.
const budgetedRows = computed(() => (rows.value as ReportRow[]).map(row => ({
  ...row,
  groupName: row.groupId ? (groupFlat.value.find(group => group.id === row.groupId)?.name || t('Ungrouped')) : t('Ungrouped'),
  // 監控自己設了 SLO 就用它的目標；其他監控用報表上選的 SLA 目標
  errorBudgetMinutes: errorBudgetMinutes(row.uptimeValue, row.downtimeMinutes || 0, period.value, (row as any).sloTarget ?? slaTarget.value),
})))
/** 監控自己的 SLO 目標優先，否則用報表上選的 SLA 目標 */
function rowTarget(row: any): number { return typeof row?.sloTarget === 'number' ? row.sloTarget : slaTarget.value }
const searchedRows = computed(() => matchReportRows(budgetedRows.value, search.value))
const statusFilteredRows = computed(() => filterReportStatus(searchedRows.value as ReportRow[], statusFilter.value))
const focusCounts = computed(() => reportFocusCounts(statusFilteredRows.value as ReportRow[], slaTarget.value))
const focusedRows = computed(() => filterReportRows(statusFilteredRows.value as ReportRow[], focus.value, slaTarget.value))
const groupFilter = ref(initialView.group)
const groupOptions = computed(() => [
  {value:'all', label:t('All groups'), depth:0},
  {value:'none', label:t('Ungrouped'), depth:0},
  ...groupFlat.value.map(group => ({value:String(group.id), label:group.name, depth:group.depth})),
])
const groupedRows = computed(() => groupReportRows((focusedRows.value as ReportRow[]).map(row => ({
  ...row, groupName: row.groupId ? (groupFlat.value.find(group => group.id === row.groupId)?.name || t('Ungrouped')) : t('Ungrouped'),
  viewStatus: row.viewStatus || (row.active === false ? 'paused' : 'pending'),
}))).map(group => ({...group, rows:sortReportRows(group.rows, sortKey.value, sortDir.value)})))
const collapsedGroups = ref<Set<string>>(new Set())
function toggleGroup(key: string) {
  const next = new Set(collapsedGroups.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  collapsedGroups.value = next
}
function collapseAllGroups() { collapsedGroups.value = new Set(groupedRows.value.map(group => group.key)) }
function expandAllGroups() { collapsedGroups.value = new Set() }
const comparePeriod = ref<string>(initialView.compare)
// A compare equal to the primary period yields a fake Δ=0; and comparison-only
// focuses must not survive disabling the comparison (an invisible empty filter).
function normalizeComparison() {
  if (comparePeriod.value !== 'none' && comparePeriod.value === period.value) comparePeriod.value = 'none'
  if (comparePeriod.value === 'none' && (focus.value === 'declining' || focus.value === 'improving')) focus.value = 'all'
  if (comparePeriod.value === 'none' && ['uptimeDelta','compareUptimeValue','pingDelta'].includes(sortKey.value)) {
    sortKey.value = 'uptimeValue'; sortDir.value = 'asc'
  }
  selectedColumns.value = normalizeReportColumns(selectedColumns.value, comparePeriod.value !== 'none')
}
function selectPeriod(value:(typeof periods)[number]['value']) {
  period.value = value
  normalizeComparison()
}
function selectLimit(value: string | number) {
  const parsed = Number(value)
  limit.value = [200,500,1000].includes(parsed) ? parsed : 200
}
function selectCompare(value: string) {
  comparePeriod.value = value
  normalizeComparison()
}
const compareOptions = computed(() => periods.filter(item => item.value !== period.value))
const focusOptions = computed<ReportFocus[]>(() => ['all','below99','downtime','paused','lowCoverage','overBudget',
  ...(comparePeriod.value !== 'none' ? ['declining','improving'] as ReportFocus[] : [])])
const trend = computed(() => reportTrendSummary(statusFilteredRows.value as ReportRow[]))
const sortKey = ref<ReportSortKey>(initialView.sort as ReportSortKey)
const sortDir = ref<ReportSortDirection>(initialView.dir as ReportSortDirection)
normalizeComparison()
const summary = computed(() => reportSummary(focusedRows.value as ReportRow[], slaTarget.value))

// Only render a page of rows; group headers keep their full-window subtotals.
const REPORT_PAGE_SIZE = 100
const reportPage = ref(initialView.page)
const allDisplayRows = computed(() => groupedRows.value.flatMap(group => group.rows))
const pageCount = computed(() => Math.max(1, Math.ceil(allDisplayRows.value.length / REPORT_PAGE_SIZE)))
const pagedGroups = computed(() => {
  const ids = new Set(allDisplayRows.value.slice((reportPage.value - 1) * REPORT_PAGE_SIZE, reportPage.value * REPORT_PAGE_SIZE).map(row => row.id))
  return groupedRows.value
    .map(group => ({...group, rows: group.rows.filter(row => ids.has(row.id))}))
    .filter(group => group.rows.length)
})
watch([period, groupFilter, slaTarget, comparePeriod, limit, focus, statusFilter, search, sortKey, sortDir], () => { reportPage.value = 1 })
watch(pageCount, count => { if (reportPage.value > count) reportPage.value = count })
const tableViewport = ref<HTMLElement | null>(null)
watch(reportPage, () => { nextTick(() => { if (tableViewport.value) tableViewport.value.scrollTop = 0 }) })

function toggleSort(key: ReportSortKey) {
  if (sortKey.value === key) sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  else { sortKey.value = key; sortDir.value = 'asc' }
}
function ariaSort(key: ReportSortKey) {
  return sortKey.value === key ? (sortDir.value === 'asc' ? 'ascending' : 'descending') : 'none'
}

const loadProgress = ref<{stage:'monitors'|'uptime'|'compare'; done:number; total:number} | null>(null)
let loadSeq = 0
let loadAbort: AbortController | undefined
function cancelLoad() {
  loadSeq++
  loadAbort?.abort(); loadAbort = undefined
  loading.value = false
  loadProgress.value = null
  error.value = t('Report load cancelled')
}
function retryLoad() { void load() }
const copyStatus = ref<{ok:boolean; text:string} | null>(null)
async function copyReportUrl() {
  try {
    const resolved = router.resolve({path:route.path, query:currentReportQuery()})
    const url = new URL(resolved.href, window.location.origin).href
    await navigator.clipboard.writeText(url)
    copyStatus.value = {ok:true, text:t('Link copied')}
  } catch {
    copyStatus.value = {ok:false, text:t('Unable to copy link')}
  }
}

async function load() {
  const seq = ++loadSeq
  loadAbort?.abort()
  const controller = new AbortController()
  loadAbort = controller
  const signal = controller.signal
  // Snapshot the filters so a late response cannot mix with a newer selection.
  const snapshot = {
    period: period.value, compare: comparePeriod.value,
    limit: limit.value, group: groupFilter.value,
  }
  const isLatest = () => seq === loadSeq && !signal.aborted
  const progress = (stage:'monitors'|'uptime'|'compare', done:number, total:number) => {
    if (isLatest()) loadProgress.value = {stage, done, total}
  }
  loading.value = true
  error.value = ''
  progress('monitors', 0, snapshot.limit)
  try {
    // The API caps a page at 200; walk cursors until the chosen limit is covered.
    const monitors: any[] = []
    const seenIds = new Set<number>()
    let cursor: string | undefined
    let moreAvailable = false
    while (monitors.length < snapshot.limit) {
      const result = await $fetch<any>('/api/v1/monitors', { query: {
        limit: Math.min(200, snapshot.limit - monitors.length),
        ...(cursor ? { cursor } : {}),
        ...(snapshot.group !== 'all' ? { groupId: snapshot.group } : {}),
      }, signal })
      const page = result?.data || []
      moreAvailable = !!result?.page?.hasMore
      let added = 0
      for (const monitor of page) {
        if (seenIds.has(monitor.id)) continue
        seenIds.add(monitor.id); monitors.push(monitor); added++
      }
      progress('monitors', monitors.length, snapshot.limit)
      const next = result?.page?.nextCursor
      if (!page.length || !added || !result?.page?.hasMore || !next) break
      cursor = next
    }
    if (!monitors.length) {
      if (isLatest()) { rows.value = []; truncated.value = moreAvailable; lastUpdatedAt.value = new Date().toISOString() }
      return
    }
    // Batches of 100 keep the endpoint within its bounded fan-out.
    const batches: string[] = []
    for (let i = 0; i < monitors.length; i += 100) batches.push(monitors.slice(i, i + 100).map((m: any) => m.id).join(','))
    progress('uptime', 0, batches.length)
    let uptimeDone = 0
    const responses = await Promise.all(batches.map(idsPart => $fetch<any>('/api/v1/monitors/uptime-batch', {
      query: { ids: idsPart, period: snapshot.period, details: 'true' }, signal,
    }).then(result => { progress('uptime', ++uptimeDone, batches.length); return result })))
    const details = Object.assign({}, ...responses.map(r => r.details || {}))
    let compareDetails: Record<string, any> = {}
    if (snapshot.compare !== 'none') {
      progress('compare', 0, batches.length)
      let compareDone = 0
      const compareResponses = await Promise.all(batches.map(idsPart => $fetch<any>('/api/v1/monitors/uptime-batch', {
        query: { ids: idsPart, period: snapshot.compare, details: 'true' }, signal,
      }).then(result => { progress('compare', ++compareDone, batches.length); return result })))
      compareDetails = Object.assign({}, ...compareResponses.map(r => r.details || {}))
    }
    if (!isLatest()) return
    rows.value = monitors.map((m: any) => {
      const d = details[String(m.id)] || {}
      const uptimeValue = typeof d.uptime === 'number' ? d.uptime : null
      const cd = compareDetails[String(m.id)] || {}
      const compareUptimeValue = typeof cd.uptime === 'number' ? cd.uptime : null
      return {
        id: m.id,
        name: m.name,
        type: m.type,
        active: m.active,
        groupId: m.groupId ?? null,
        sloTarget: typeof m.sloTarget === 'number' ? m.sloTarget : null,
        viewStatus: m.viewStatus || null,
        lastCheckedAt: m.state?.checkedAt ? String(m.state.checkedAt) : null,
        lastCheckCode: m.state?.checkCode || null,
        uptimeValue,
        compareUptimeValue,
        uptimeDelta: uptimeDelta(uptimeValue, compareUptimeValue),
        uptime: typeof d.uptime === 'number' ? `${d.uptime.toFixed(2)}%` : '—',
        downtimeMinutes: uptimeValue === null ? null : (d.downtimeMinutes || 0),
        downtime: uptimeValue === null ? '—' : t('{count} min', { count: d.downtimeMinutes || 0 }),
        checksUp: uptimeValue === null ? null : (d.upCount || 0),
        checksTotal: uptimeValue === null ? null : (d.upCount || 0) + (d.downCount || 0),
        checks: uptimeValue === null ? '—' : `${d.upCount || 0} / ${(d.upCount || 0) + (d.downCount || 0)}`,
        coverageValue: uptimeValue === null ? null : (typeof d.coverage === 'number' ? d.coverage * 100 : null),
        coverage: uptimeValue === null || typeof d.coverage !== 'number' ? '—' : `${Math.round(d.coverage * 100)}%`,
        avgPing: typeof d.avgPing === 'number' ? d.avgPing : null,
        compareAvgPing: typeof cd.avgPing === 'number' ? cd.avgPing : null,
        pingDelta: typeof d.avgPing === 'number' && typeof cd.avgPing === 'number' ? d.avgPing - cd.avgPing : null,
      }
    })
    truncated.value = moreAvailable
    lastUpdatedAt.value = new Date().toISOString()
  } catch (e: any) {
    if (!isLatest()) return
    error.value = signal.aborted ? t('Report load cancelled') : (e?.data?.message || t('Unable to load report'))
  } finally {
    if (isLatest()) {
      loading.value = false
      loadProgress.value = null
      loadAbort = undefined
    }
  }
}

function csvCell(value: unknown) {
  const text = String(value ?? '')
  // Spreadsheet formula injection guard.
  const safe = /^[\s=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

function exportCsv() {
  if (!allDisplayRows.value.length) return
  const columns = visibleColumns.value
  const lines = [columns.map(key => csvCell(columnMeta(key).csv)).join(',')]
  for (const row of allDisplayRows.value) {
    const rowWithGroup = {...row, groupName: row.groupId ? (groupFlat.value.find(group => group.id === row.groupId)?.name || t('Ungrouped')) : t('Ungrouped')}
    lines.push(columns.map(key => csvCell(cellText(rowWithGroup, key))).join(','))
  }
  const blob = new Blob(['\uFEFF', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `availability-${period.value}-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

onMounted(async () => { await loadGroups().catch(() => {}); await load() })
watch([period, limit, comparePeriod, groupFilter], () => {
  // Never present a failed new condition with the old condition's rows/timestamp.
  rows.value = []
  truncated.value = false
  lastUpdatedAt.value = null
  void load()
})
</script>

<template>
  <div class="space-y-6">
    <!-- 標題列：左標題、右操作；篩選全部放在下方同一張卡片（原本全擠在一排 flex-wrap，標籤＋下拉與按鈕高度不一而跑版） -->
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-highlighted">{{$t('Availability report')}}</h1>
        <p class="text-sm text-toned mt-1">{{$t('Uptime, downtime and check counts across your monitors.')}}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2" role="group" :aria-label="$t('Actions')">
        <span v-if="copyStatus" :role="copyStatus.ok ? 'status' : 'alert'" :class="copyStatus.ok ? 'text-xs text-secondary' : 'text-xs text-red-400'">{{ copyStatus.text }}</span>
        <button type="button" class="btn btn-secondary" :disabled="loading" @click="retryLoad">{{ $t('Refresh') }}</button>
        <button type="button" class="btn btn-secondary" @click="copyReportUrl">{{ $t('Copy link') }}</button>
        <!-- Export CSV 放在 Columns 之前：Columns 下拉是 absolute z-20，放在它後面的話
             在 flex-wrap 工具列換行時會被下拉面板覆蓋、按鈕點不到。 -->
        <button class="btn btn-primary" :disabled="!allDisplayRows.length || loading" @click="exportCsv">
          {{ $t('Export CSV') }}<template v-if="rows.length"> ({{ allDisplayRows.length }})</template>
        </button>
        <details class="relative">
          <summary class="btn btn-secondary cursor-pointer list-none" :aria-label="$t('Columns')">{{ $t('Columns') }}</summary>
          <div class="absolute right-0 z-20 mt-1 p-2 rounded-lg border border-current/15 bg-[var(--bg-secondary)] shadow-lg space-y-1 min-w-40">
            <label v-for="key in REPORT_COLUMNS" v-show="comparePeriod !== 'none' || (key !== 'compare' && key !== 'pingDelta')" :key="key" class="flex items-center gap-2 text-xs whitespace-nowrap">
              <input type="checkbox" :checked="selectedColumns.includes(key)" :aria-label="$t('Column {name}', { name: $t(columnMeta(key).label) })" @change="toggleColumn(key)">
              {{ $t(columnMeta(key).label) }}
            </label>
          </div>
        </details>
      </div>
    </div>

    <section class="report-filters" data-testid="report-filters">
      <div class="report-field">
        <span class="report-label">{{ $t('Report period') }}</span>
        <div class="report-periods" role="group" :aria-label="$t('Report period')">
          <button v-for="item in periods" :key="item.value" type="button" class="report-period"
            :aria-pressed="period === item.value"
            :class="{ 'report-period-active': period === item.value }" @click="selectPeriod(item.value)">
            {{ $t(item.label) }}
          </button>
        </div>
      </div>
      <label class="report-field">
        <span class="report-label">{{$t('Compare with')}}</span>
        <CommonAppNativeSelect :model-value="comparePeriod" class="select-field w-44" :aria-label="$t('Compare with period')" @update:model-value="selectCompare">
          <option value="none">{{$t('None')}}</option>
          <option v-for="item in compareOptions" :key="item.value" :value="item.value">{{ $t(item.label) }}</option>
        </CommonAppNativeSelect>
      </label>
      <label class="report-field">
        <span class="report-label">{{$t('Group')}}</span>
        <CommonAppNativeSelect v-model="groupFilter" class="select-field w-44" :aria-label="$t('Filter report by group')">
          <option v-for="option in groupOptions" :key="option.value" :value="option.value">{{ '— '.repeat(option.depth) + option.label }}</option>
        </CommonAppNativeSelect>
      </label>
      <label class="report-field">
        <span class="report-label">{{$t('SLA target')}}</span>
        <CommonAppNativeSelect v-model.number="slaTarget" class="select-field w-28" :aria-label="$t('SLA target')">
          <option :value="99">99%</option><option :value="99.9">99.9%</option><option :value="95">95%</option>
        </CommonAppNativeSelect>
      </label>
      <label class="report-field">
        <span class="report-label">{{$t('Limit')}}</span>
        <CommonAppNativeSelect :model-value="limit" class="select-field w-28" :aria-label="$t('Report limit')" @update:model-value="selectLimit">
          <option :value="200">200</option><option :value="500">500</option><option :value="1000">1000</option>
        </CommonAppNativeSelect>
      </label>
      <label class="report-field report-search">
        <span class="report-label">
          {{ $t('Search') }}
          <template v-if="rows.length"> · <span class="font-normal" :aria-label="$t('Report rows count')" role="status" aria-live="polite" aria-atomic="true">{{ focusedRows.length }} / {{ rows.length }}</span></template>
        </span>
        <input v-model="searchInput" type="search" class="input-field w-full" :placeholder="$t('Search loaded report rows')" :aria-label="$t('Search monitors')" />
      </label>
      <button type="button" class="btn btn-secondary report-reset" @click="resetView">{{ $t('Reset filters') }}</button>
    </section>

    <p v-if="truncated && rows.length" role="status" class="text-xs text-yellow-600 dark:text-yellow-400" :aria-label="$t('Report truncated')">
      {{ $t('Only the first {count} monitors loaded', {count:rows.length}) }}
    </p>
    <p v-if="lastUpdatedAt" class="text-xs text-secondary" :aria-label="$t('Report last updated')">{{ $t('Last updated') }}: {{ lastUpdatedAt }} (UTC)</p>
    <p v-if="error" role="alert" class="text-red-400">{{ error }} <button type="button" class="link ml-2" @click="retryLoad">{{ $t('Retry') }}</button></p>
    <p v-if="loading" class="text-secondary" :aria-label="$t('Report loading progress')">
      {{$t('Loading report…')}}
      <template v-if="loadProgress"> · {{ $t(loadProgress.stage === 'monitors' ? 'Monitors' : loadProgress.stage === 'uptime' ? 'Uptime' : 'Comparison') }} {{ loadProgress.done }}/{{ loadProgress.total }}</template>
      <button type="button" class="link ml-2" @click="cancelLoad">{{ $t('Cancel') }}</button>
    </p>
    <div v-if="!loading && !rows.length && !error && groupFilter !== 'all'" class="card card-body text-center text-secondary">
      {{ $t('No events match these filters') }}
      <button type="button" class="link ml-2" @click="clearGroupFilter()">{{ $t('Reset filters') }}</button>
    </div>
    <div v-else-if="!loading && !rows.length && !error" class="card card-body text-center text-secondary">{{$t('No monitors to report yet.')}}</div>
    <div v-else-if="!loading && !error && (!statusFilteredRows.length || !focusedRows.length)" class="card card-body text-center text-secondary">
      {{ $t('No events match these filters') }}
      <button type="button" class="link ml-2" @click="clearEmptyFilters()">{{ $t('Reset filters') }}</button>
    </div>
    <div v-else-if="rows.length">
      <div class="flex flex-wrap items-center gap-2 mb-3" :aria-label="$t('Report status')">
        <button v-for="option in (['all','up','down','maintenance','stale','paused','pending'] as ReportStatus[])" :key="option" type="button"
          class="badge cursor-pointer" :class="statusFilter === option ? 'badge-primary' : 'badge-secondary'"
          :aria-pressed="statusFilter === option" @click="statusFilter = option">
          {{ $t(option === 'all' ? 'All statuses' : option === 'stale' ? 'Stale' : option === 'paused' ? 'Paused' : option === 'pending' ? 'Pending' : option === 'up' ? 'Up' : option === 'down' ? 'Down' : 'Maintenance') }}: {{ statusCounts[option] }}
        </button>
      </div>
      <div class="flex flex-wrap items-center gap-2 mb-3" :aria-label="$t('Report focus')">
        <button v-for="option in focusOptions" :key="option" type="button"
          class="badge cursor-pointer" :class="focus === option ? 'badge-primary' : 'badge-secondary'"
          :aria-pressed="focus === option" @click="focus = option">
          {{ option === 'below99' ? `${$t('Below')} ${slaTarget}%` : $t(option === 'all' ? 'All' : option === 'downtime' ? 'With downtime' : option === 'lowCoverage' ? 'Low coverage' : option === 'overBudget' ? 'Over budget' : option === 'declining' ? 'Declining' : option === 'improving' ? 'Improving' : 'Paused') }}: {{ focusCounts[option] }}
        </button>
      </div>
      <div class="flex flex-wrap gap-3 mb-3" :aria-label="$t('Report summary')">
        <span class="badge badge-secondary">{{ summary.monitors }} {{ $t('Monitors') }}</span>
        <span class="badge badge-secondary">{{ $t('Average uptime') }}: {{ summary.averageUptime || '—' }}</span>
        <button type="button" class="badge badge-warning cursor-pointer" @click="focus = 'below99'">{{ $t('Below') }} {{ slaTarget }}%: {{ summary.belowTarget }}</button>
        <span class="badge badge-danger">{{ $t('Total downtime') }}: {{ $t('{count} min', { count: summary.totalDowntimeMinutes }) }}</span>
        <span class="badge badge-secondary" :aria-label="$t('Unknown monitors')">{{ $t('Unknown monitors') }}: {{ summary.unknownUptime }}</span>
        <template v-if="comparePeriod !== 'none'">
          <button type="button" class="badge badge-success cursor-pointer" :aria-pressed="focus === 'improving'" @click="focus = 'improving'">{{ $t('Improving') }}: {{ trend.improving }}</button>
          <button type="button" class="badge badge-danger cursor-pointer" :aria-pressed="focus === 'declining'" @click="focus = 'declining'">{{ $t('Declining') }}: {{ trend.declining }}</button>
        </template>
      </div>
      <div class="flex flex-wrap gap-2 mb-3">
        <button type="button" class="btn btn-secondary" @click="collapseAllGroups">{{ $t('Collapse all groups') }}</button>
        <button type="button" class="btn btn-secondary" @click="expandAllGroups">{{ $t('Expand all groups') }}</button>
      </div>
      <div ref="tableViewport" class="card report-table-scroll" role="region" :aria-label="$t('Report table viewport')" tabindex="0">
      <table class="table">
        <thead>
          <tr>
            <th v-for="key in visibleColumns" :key="key" :aria-sort="columnMeta(key).sort ? ariaSort(columnMeta(key).sort) : undefined">
              <!-- 可排序與不可排序的欄名同一個字級（原本不可排序的是大字、可排序的是小字，看起來像跑版） -->
              <button v-if="columnMeta(key).sort" class="report-th link" @click="toggleSort(columnMeta(key).sort!)">
                {{ $t(columnMeta(key).label) }} {{ sortKey === columnMeta(key).sort ? (sortDir === 'asc' ? '↑' : '↓') : '' }}
              </button>
              <span v-else class="report-th text-secondary">{{ $t(columnMeta(key).label) }}</span>
            </th>
          </tr>
        </thead>
        <tbody v-for="group in pagedGroups" :key="group.key">
          <tr class="bg-gray-100 dark:bg-gray-800">
            <td :colspan="visibleColumns.length" class="font-medium">
              <button type="button" class="w-full text-left" :aria-label="$t('Toggle group {name}', { name: group.name })" :aria-expanded="!collapsedGroups.has(group.key)" @click="toggleGroup(group.key)">
                {{ collapsedGroups.has(group.key) ? '▸' : '▾' }} {{ group.name }}
                <span class="text-xs text-secondary ml-2">{{ group.summary.monitors }} {{ $t('monitors') }} · {{ $t('Average uptime') }} {{ group.summary.averageUptime || '—' }} · {{ $t('Total downtime') }} {{ $t('{count} min', { count: group.summary.totalDowntimeMinutes }) }} · {{ $t('Unknown') }} {{ group.summary.unknownUptime }}</span>
              </button>
            </td>
          </tr>
          <template v-for="row in group.rows" :key="`${group.key}-${row.id}`">
          <tr v-if="!collapsedGroups.has(group.key)" class="hover-row">
            <td v-for="key in visibleColumns" :key="key" :class="{'text-secondary': key === 'type' || key === 'ping' || key === 'downtime' || key === 'checks' || key === 'coverage',  'text-sm': key === 'type', 'font-medium': key === 'uptime' || key === 'compare'}">
              <template v-if="key === 'name'">
                <NuxtLink :to="{path:`/monitors/${row.id}`, query:{from:route.fullPath, period}}" class="link font-medium">{{ row.name }}</NuxtLink>
                <span v-if="!row.active" class="text-xs text-secondary ml-2">{{$t('paused')}}</span>
              </template>
              <span v-else-if="key === 'status'" :class="statusBadgeTone(row.viewStatus)" class="badge" :title="`${row.lastCheckedAt || '—'} ${row.lastCheckCode || ''}`">{{ $t(row.viewStatus || 'pending') }}</span>
              <span v-else-if="key === 'checked'" class="text-xs" :class="reportFreshness(row.lastCheckedAt, reportNow, row.viewStatus).tone" :title="`${row.lastCheckedAt || '—'} ${row.lastCheckCode || ''}`">{{ reportFreshness(row.lastCheckedAt, reportNow).text }}</span>
              <template v-else-if="key === 'uptime'">
                <span :class="uptimeColorClass(row.uptimeValue, rowTarget(row))" :title="$t('Uptime against current SLA target') + ': ' + rowTarget(row) + '%'">{{ row.uptime }}</span>
                <span v-if="row.sloTarget" class="ml-1 text-[10px] font-semibold text-secondary" :title="$t('This monitor has its own SLO target')" data-testid="report-row-slo">SLO {{ row.sloTarget }}%</span>
                <span class="block h-1 w-full bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden mt-1">
                  <span class="block h-full rounded-full" :class="uptimeBarClass(row.uptimeValue, slaTarget)" :style="{ width: `${Math.min(row.uptimeValue || 0, 100)}%` }" />
                </span>
              </template>
              <span v-else-if="key === 'budget'" class="text-xs" :class="errorBudgetTone(row.errorBudgetMinutes ?? null, period, rowTarget(row))">{{ cellText(row, key) || '—' }}</span>
              <span v-else-if="key === 'compare'" :class="uptimeDeltaClass(row.uptimeDelta ?? null)" :title="$t('Comparison') + ': ' + comparePeriod">
                {{ cellText(row, key) || '—' }}
                <span class="text-xs text-secondary">{{ $t('vs') }} {{ row.compareUptimeValue == null ? '—' : `${row.compareUptimeValue.toFixed(2)}%` }}</span>
              </span>
              <span v-else-if="key === 'type'" class="whitespace-nowrap">{{ $t(getMonitorTypeMeta(String(row.type)).label) }}</span>
              <span v-else-if="key === 'ping'">{{ cellText(row, key) || '—' }}{{ row.avgPing == null ? '' : pingSuffix(row) }}</span>
              <span v-else-if="key === 'pingDelta'" :class="pingDeltaClass(row.pingDelta ?? null)" :title="$t('Comparison') + ': ' + comparePeriod">
                {{ cellText(row, key) || '—' }}{{ row.pingDelta == null ? '' : pingSuffix(row) }}
                <span class="text-xs text-secondary">{{ $t('vs') }} {{ row.compareAvgPing == null ? '—' : `${row.compareAvgPing}${pingSuffix(row)}` }}</span>
              </span>
              <span v-else>{{ cellText(row, key) }}</span>
            </td>
          </tr>
          </template>
        </tbody>
      </table>
      </div>
      <div class="flex items-center justify-end mt-3" :aria-label="$t('Report pagination')">
        <span class="sr-only" role="status" aria-live="polite" aria-atomic="true">{{ $t('Page number') }} {{ reportPage }} / {{ pageCount }}</span>
        <CommonPagination v-model:current-page="reportPage" :total-pages="pageCount" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.report-th { font-size: 0.75rem; font-weight: 600; text-align: left; line-height: 1.2; }
.report-filters {
  display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.75rem 1rem;
  padding: 1rem; border: 1px solid var(--border-color); border-radius: 0.75rem; background: var(--bg-secondary);
}
.report-field { display: flex; flex-direction: column; gap: 0.35rem; min-width: 0; }
.report-label { font-size: 0.75rem; font-weight: 600; color: var(--text-tertiary); white-space: nowrap; }
.report-search { flex: 1 1 14rem; }
.report-reset { margin-left: auto; }
.report-periods { display: inline-flex; flex-wrap: wrap; border: 1px solid var(--border-color); border-radius: 0.5rem; overflow: hidden; background: var(--bg-tertiary); }
.report-period { padding: 0.45rem 0.85rem; font-size: 0.8125rem; font-weight: 600; color: var(--text-tertiary); white-space: nowrap; }
.report-period + .report-period { border-left: 1px solid var(--border-color); }
.report-period:hover { color: var(--text-primary); }
.report-period-active, .report-period-active:hover { background: var(--uk-primary); color: var(--uk-on-primary, #fff); }
@media (max-width: 640px) {
  .report-field, .report-periods { width: 100%; }
  .report-periods { display: grid; grid-template-columns: 1fr 1fr; }
  .report-period + .report-period { border-left: 0; }
  .report-period:nth-child(even) { border-left: 1px solid var(--border-color); }
  .report-period:nth-child(n+3) { border-top: 1px solid var(--border-color); }
  .report-field :deep(select), .report-field select { width: 100%; }
  .report-period { flex: 1 1 auto; text-align: center; }
  .report-reset { margin-left: 0; width: 100%; }
}
.report-table-scroll {
  max-height: 70vh;
  overflow: auto;
}
.report-table-scroll :deep(thead th) {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--bg-card);
}
.report-table-scroll :deep(thead th:first-child) {
  left: 0;
  z-index: 3;
}
.report-table-scroll :deep(tbody tr.hover-row td:first-child) {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--bg-card);
  box-shadow: 1px 0 0 var(--bg-tertiary);
}
</style>
