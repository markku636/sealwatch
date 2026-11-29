<script setup lang="ts">
definePageMeta({ middleware: ['auth'] })
const { t } = (useI18n as any)()
import { sortReportRows, reportSummary, reportTrendSummary, groupReportRows, filterReportRows, reportFocusCounts, uptimeDelta, uptimeDeltaClass, uptimeColorClass, uptimeBarClass, type ReportRow, type ReportSortKey, type ReportSortDirection, type ReportFocus } from '~/utils/report-sort'
import { matchReportRows } from '~/utils/report-search'
import { filterReportStatus, reportStatusCounts, statusBadgeTone, type ReportStatus } from '~/utils/report-sort'
import { reportFreshness, freshnessSortValue } from '~/utils/report-freshness'
import { errorBudgetMinutes, errorBudgetTone } from '~/utils/report-sort'
import { parseReportView, serializeReportView, REPORT_VIEW_DEFAULTS } from '~/utils/report-view-state'
const route = useRoute(), router = useRouter()
const initialView = parseReportView(route.query as Record<string, unknown>)
let syncingQuery = false
onMounted(() => {
  watch([period, groupFilter, slaTarget, comparePeriod, limit, focus, statusFilter, search, sortKey, sortDir], () => {
    if (syncingQuery || !import.meta.client) return
    const state = {
      period: period.value, group: groupFilter.value, sla: slaTarget.value,
      compare: comparePeriod.value, limit: limit.value, focus: focus.value,
      status: statusFilter.value, q: search.value, sort: sortKey.value, dir: sortDir.value,
    }
    void router.replace({query:serializeReportView(state, route.query as Record<string, unknown>)})
  })
})
function resetView() {
  syncingQuery = true
  Object.assign(initialView, REPORT_VIEW_DEFAULTS)
  period.value = '30d'; groupFilter.value = 'all'; slaTarget.value = 99
  comparePeriod.value = 'none'; limit.value = 200; focus.value = 'all'
  statusFilter.value = 'all'; searchInput.value = ''; search.value = ''
  sortKey.value = 'uptimeValue'; sortDir.value = 'asc'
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
const loading = ref(true)
const rows = ref<any[]>([])
const error = ref('')
const slaTarget = ref(initialView.sla)
const statusFilter = ref<ReportStatus>(initialView.status)
const statusCounts = computed(() => reportStatusCounts(searchedRows.value as ReportRow[]))
function clearStatus() { statusFilter.value = 'all' }
const focus = ref<ReportFocus>(initialView.focus)
const searchedRows = computed(() => matchReportRows(rows.value as ReportRow[], search.value))
const statusFilteredRows = computed(() => filterReportStatus(searchedRows.value as ReportRow[], statusFilter.value))
const focusCounts = computed(() => reportFocusCounts(statusFilteredRows.value as ReportRow[], slaTarget.value))
const focusedRows = computed(() => filterReportRows(statusFilteredRows.value as ReportRow[], focus.value, slaTarget.value))
function clearFocus() { focus.value = 'all' }
const groupFilter = ref(initialView.group)
const groupOptions = computed(() => [
  {value:'all', label:t('All groups'), depth:0},
  {value:'none', label:t('Ungrouped'), depth:0},
  ...groupFlat.value.map(group => ({value:String(group.id), label:group.name, depth:group.depth})),
])
const groupedRows = computed(() => groupReportRows((focusedRows.value as ReportRow[]).map(row => ({
  ...row, groupName: row.groupId ? (groupFlat.value.find(group => group.id === row.groupId)?.name || t('Ungrouped')) : t('Ungrouped'),
  viewStatus: row.viewStatus || (row.active === false ? 'paused' : 'pending'),
}))))
const collapsedGroups = ref<Set<string>>(new Set())
function toggleGroup(key: string) {
  const next = new Set(collapsedGroups.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  collapsedGroups.value = next
}
const comparePeriod = ref<string>(initialView.compare)
const compareOptions = computed(() => periods.filter(item => item.value !== period.value))
const trend = computed(() => reportTrendSummary(statusFilteredRows.value as ReportRow[]))
const sortKey = ref<ReportSortKey>(initialView.sort as ReportSortKey)
const sortDir = ref<ReportSortDirection>(initialView.dir as ReportSortDirection)
const sortedRows = computed(() => sortReportRows(focusedRows.value as ReportRow[], sortKey.value, sortDir.value))
const summary = computed(() => reportSummary(statusFilteredRows.value as ReportRow[], slaTarget.value))

function toggleSort(key: ReportSortKey) {
  if (sortKey.value === key) sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  else { sortKey.value = key; sortDir.value = 'asc' }
}
function ariaSort(key: ReportSortKey) {
  return sortKey.value === key ? (sortDir.value === 'asc' ? 'ascending' : 'descending') : 'none'
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const result = await $fetch<any>('/api/v1/monitors', { query: {
      limit: limit.value,
      ...(groupFilter.value !== 'all' ? { groupId: groupFilter.value } : {}),
    } })
    const monitors = result?.data || []
    if (!monitors.length) { rows.value = []; return }
    // Batches of 100 keep the endpoint within its bounded fan-out.
    const batches: string[] = []
    for (let i = 0; i < monitors.length; i += 100) batches.push(monitors.slice(i, i + 100).map((m: any) => m.id).join(','))
    const responses = await Promise.all(batches.map(idsPart => $fetch<any>('/api/v1/monitors/uptime-batch', {
      query: { ids: idsPart, period: period.value, details: 'true' },
    })))
    const details = Object.assign({}, ...responses.map(r => r.details || {}))
    let compareDetails: Record<string, any> = {}
    if (comparePeriod.value !== 'none') {
      const compareResponses = await Promise.all(batches.map(idsPart => $fetch<any>('/api/v1/monitors/uptime-batch', {
        query: { ids: idsPart, period: comparePeriod.value, details: 'true' },
      })))
      compareDetails = Object.assign({}, ...compareResponses.map(r => r.details || {}))
    }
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
        viewStatus: m.viewStatus || null,
        lastCheckedAt: m.state?.checkedAt ? String(m.state.checkedAt).slice(0, 16) : null,
        lastCheckCode: m.state?.checkCode || null,
        uptimeValue,
        errorBudgetMinutes: errorBudgetMinutes(uptimeValue, d.downtimeMinutes || 0, period.value, slaTarget.value),
        compareUptimeValue,
        uptimeDelta: uptimeDelta(uptimeValue, compareUptimeValue),
        uptime: typeof d.uptime === 'number' ? `${d.uptime.toFixed(2)}%` : '—',
        downtimeMinutes: d.downtimeMinutes || 0,
        downtime: d.downtimeMinutes ? `${d.downtimeMinutes} min` : '0 min',
        checksUp: d.upCount || 0,
        checksTotal: (d.upCount || 0) + (d.downCount || 0),
        checks: `${d.upCount || 0} / ${(d.upCount || 0) + (d.downCount || 0)}`,
        coverageValue: typeof d.coverage === 'number' ? d.coverage * 100 : null,
        coverage: typeof d.coverage === 'number' ? `${Math.round(d.coverage * 100)}%` : '—',
      }
    })
  } catch (e: any) {
    error.value = e?.data?.message || t('Unable to load report')
  } finally {
    loading.value = false
  }
}

function csvCell(value: unknown) {
  const text = String(value ?? '')
  // Spreadsheet formula injection guard.
  const safe = /^[\s=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

function exportCsv() {
  if (!rows.value.length) return
  const comparing = comparePeriod.value !== 'none'
  const header = ['Monitor', 'Group', 'Current status', 'Last checked', 'Type', 'Status', 'Uptime', 'Budget left (min)', 'Downtime', 'Checks (up/total)', 'Coverage',
    ...(comparing ? [`Uptime (${comparePeriod.value})`, 'Change'] : [])]
  const lines = [header.map(csvCell).join(',')]
  for (const row of sortedRows.value) {
    const groupName = row.groupId ? (groupFlat.value.find(group => group.id === row.groupId)?.name || t('Ungrouped')) : t('Ungrouped')
    lines.push([row.name, groupName, row.viewStatus || 'pending', String(row.lastCheckedAt || ''), row.type, row.active ? 'active' : 'paused', row.uptime,
      row.errorBudgetMinutes === null || row.errorBudgetMinutes === undefined ? '' : String(row.errorBudgetMinutes),
      row.downtime, row.checks, row.coverage,
      ...(comparing ? [row.compareUptimeValue === null ? '—' : `${row.compareUptimeValue.toFixed(2)}%`,
        row.uptimeDelta === null ? '—' : `${row.uptimeDelta > 0 ? '+' : ''}${row.uptimeDelta.toFixed(2)}`] : []),
    ].map(csvCell).join(','))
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
watch([period, limit, comparePeriod, groupFilter], load)
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-highlighted">{{$t('Availability report')}}</h1>
        <p class="text-sm text-toned mt-1">{{$t('Uptime, downtime and check counts across your monitors.')}}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn btn-secondary" @click="resetView">{{ $t('Reset filters') }}</button>
        <input v-model="searchInput" type="search" class="input-field max-w-xs" :placeholder="$t('Search loaded report rows')" aria-label="Search monitors" />
        <span class="text-xs text-secondary">{{ searchedRows.length }} / {{ rows.length }}</span>
        <label class="text-sm text-secondary">{{$t('Group')}}
          <CommonAppNativeSelect v-model="groupFilter" class="select-field ml-2 w-40" aria-label="Filter report by group">
            <option v-for="option in groupOptions" :key="option.value" :value="option.value">{{ '— '.repeat(option.depth) + option.label }}</option>
          </CommonAppNativeSelect>
        </label>
        <label class="text-sm text-secondary">{{$t('SLA target')}}
          <CommonAppNativeSelect v-model.number="slaTarget" class="select-field ml-2 w-24" aria-label="SLA target">
            <option :value="99">99%</option><option :value="99.9">99.9%</option><option :value="95">95%</option>
          </CommonAppNativeSelect>
        </label>
        <label class="text-sm text-secondary">{{$t('Compare with')}}
          <CommonAppNativeSelect v-model="comparePeriod" class="select-field ml-2" aria-label="Compare with period">
            <option value="none">{{$t('None')}}</option>
            <option v-for="item in compareOptions" :key="item.value" :value="item.value">{{ $t(item.label) }}</option>
          </CommonAppNativeSelect>
        </label>
        <label class="text-sm text-secondary">{{$t('Limit')}}
          <CommonAppNativeSelect v-model.number="limit" class="select-field ml-2" aria-label="Report limit">
            <option :value="200">200</option><option :value="500">500</option><option :value="1000">1000</option>
          </CommonAppNativeSelect>
        </label>
        <button v-for="item in periods" :key="item.value" class="btn btn-secondary"
          :class="period === item.value ? 'ring-2 ring-primary' : ''" @click="period = item.value">
          {{ $t(item.label) }}
        </button>
        <button class="btn btn-primary" :disabled="!rows.length || loading" @click="exportCsv">
          {{ $t('Export CSV') }}
        </button>
      </div>
    </div>

    <p v-if="error" role="alert" class="text-red-400">{{ error }}</p>
    <p v-if="loading" class="text-secondary">{{$t('Loading report…')}}</p>
    <div v-else-if="!rows.length" class="card card-body text-center text-secondary">{{$t('No monitors to report yet.')}}</div>
    <div v-else-if="!statusFilteredRows.length || !focusedRows.length" class="card card-body text-center text-secondary">
      {{ $t('No events match these filters') }}
      <button type="button" class="link ml-2" @click="clearFocus(); clearStatus()">{{ $t('Clear focus') }}</button>
    </div>
    <div v-else>
      <div class="flex flex-wrap items-center gap-2 mb-3" aria-label="Report status">
        <button v-for="option in (['all','up','down','maintenance','stale','paused'] as ReportStatus[])" :key="option" type="button"
          class="badge cursor-pointer" :class="statusFilter === option ? 'badge-primary' : 'badge-secondary'"
          :aria-pressed="statusFilter === option" @click="statusFilter = option">
          {{ $t(option === 'all' ? 'All statuses' : option === 'stale' ? 'Stale' : option === 'paused' ? 'Paused' : option === 'up' ? 'Up' : option === 'down' ? 'Down' : 'Maintenance') }}: {{ statusCounts[option] }}
        </button>
      </div>
      <div class="flex flex-wrap items-center gap-2 mb-3" aria-label="Report focus">
        <button v-for="option in (['all','below99','downtime','paused','lowCoverage','overBudget'] as ReportFocus[])" :key="option" type="button"
          class="badge cursor-pointer" :class="focus === option ? 'badge-primary' : 'badge-secondary'"
          :aria-pressed="focus === option" @click="focus = option">
          {{ option === 'below99' ? `${$t('Below')} ${slaTarget}%` : $t(option === 'all' ? 'All' : option === 'downtime' ? 'With downtime' : option === 'lowCoverage' ? 'Low coverage' : option === 'overBudget' ? 'Over budget' : 'Paused') }}: {{ focusCounts[option] }}
        </button>
      </div>
      <div class="flex flex-wrap gap-3 mb-3" aria-label="Report summary">
        <span class="badge badge-secondary">{{ summary.monitors }} {{ $t('Monitors') }}</span>
        <span class="badge badge-secondary">{{ $t('Average uptime') }}: {{ summary.averageUptime || '—' }}</span>
        <button type="button" class="badge badge-warning cursor-pointer" @click="focus = 'below99'">{{ $t('Below') }} {{ slaTarget }}%: {{ summary.belowTarget }}</button>
        <span class="badge badge-danger">{{ $t('Total downtime') }}: {{ summary.totalDowntimeMinutes }} min</span>
        <template v-if="comparePeriod !== 'none'">
          <span class="badge badge-success">{{ $t('Improving') }}: {{ trend.improving }}</span>
          <span class="badge badge-danger">{{ $t('Declining') }}: {{ trend.declining }}</span>
        </template>
      </div>
      <div class="card overflow-x-auto">
      <table class="table">
        <thead>
          <tr>
            <th :aria-sort="ariaSort('name')"><button class="link text-xs" @click="toggleSort('name')">{{$t('Monitor')}} {{ sortKey === 'name' ? (sortDir === 'asc' ? '↑' : '↓') : '' }}</button></th>
            <th>{{$t('Type')}}</th>
            <th>{{$t('Current status')}}</th>
            <th :aria-sort="ariaSort('errorBudgetMinutes')"><button class="link text-xs" @click="toggleSort('errorBudgetMinutes')">{{ $t('Budget left') }} {{ sortKey === 'errorBudgetMinutes' ? (sortDir === 'asc' ? '↑' : '↓') : '' }}</button></th>
            <th :aria-sort="ariaSort('lastCheckedAt')"><button class="link text-xs" @click="toggleSort('lastCheckedAt')">{{ $t('Last checked') }} {{ sortKey === 'lastCheckedAt' ? (sortDir === 'asc' ? '↑' : '↓') : '' }}</button></th>
            <th :aria-sort="ariaSort('uptimeValue')"><button class="link text-xs" @click="toggleSort('uptimeValue')">{{$t('Uptime')}} {{ sortKey === 'uptimeValue' ? (sortDir === 'asc' ? '↑' : '↓') : '' }}</button></th>
            <th :aria-sort="ariaSort('downtimeMinutes')"><button class="link text-xs" @click="toggleSort('downtimeMinutes')">{{$t('Downtime')}} {{ sortKey === 'downtimeMinutes' ? (sortDir === 'asc' ? '↑' : '↓') : '' }}</button></th>
            <th :aria-sort="ariaSort('checksUp')"><button class="link text-xs" @click="toggleSort('checksUp')">{{$t('Checks (up/total)')}} {{ sortKey === 'checksUp' ? (sortDir === 'asc' ? '↑' : '↓') : '' }}</button></th>
            <th :aria-sort="ariaSort('coverageValue')"><button class="link text-xs" @click="toggleSort('coverageValue')">{{$t('Coverage')}} {{ sortKey === 'coverageValue' ? (sortDir === 'asc' ? '↑' : '↓') : '' }}</button></th>
            <template v-if="comparePeriod !== 'none'">
              <th :aria-sort="ariaSort('compareUptimeValue')"><button class="link text-xs" @click="toggleSort('compareUptimeValue')">{{ $t('Compare uptime') }} ({{ comparePeriod }}) {{ sortKey === 'compareUptimeValue' ? (sortDir === 'asc' ? '↑' : '↓') : '' }}</button></th>
              <th :aria-sort="ariaSort('uptimeDelta')"><button class="link text-xs" @click="toggleSort('uptimeDelta')">{{ $t('Change') }} {{ sortKey === 'uptimeDelta' ? (sortDir === 'asc' ? '↑' : '↓') : '' }}</button></th>
            </template>
          </tr>
        </thead>
        <tbody v-for="group in groupedRows" :key="group.key">
          <tr class="bg-gray-100 dark:bg-gray-800">
            <td :colspan="11 + (comparePeriod !== 'none' ? 2 : 0)" class="font-medium">
              <button type="button" class="w-full text-left" :aria-label="`Toggle group ${group.name}`" @click="toggleGroup(group.key)">
                {{ collapsedGroups.has(group.key) ? '▸' : '▾' }} {{ group.name }}
                <span class="text-xs text-secondary ml-2">{{ group.summary.monitors }} {{ $t('monitors') }} · {{ $t('Average uptime') }} {{ group.summary.averageUptime || '—' }} · {{ $t('Total downtime') }} {{ group.summary.totalDowntimeMinutes }} min</span>
              </button>
            </td>
          </tr>
          <tr v-for="row in sortReportRows(group.rows, sortKey, sortDir)" v-show="!collapsedGroups.has(group.key)" :key="`${group.key}-${row.id}`" class="hover-row">
            <td>
              <NuxtLink :to="`/monitors/${row.id}`" class="link font-medium">{{ row.name }}</NuxtLink>
              <span v-if="!row.active" class="text-xs text-secondary ml-2">{{$t('paused')}}</span>
            </td>
            <td class="text-secondary uppercase text-sm">{{ row.type }}</td>
            <td>
              <span :class="statusBadgeTone(row.viewStatus)" class="badge" :title="`${row.lastCheckedAt || '—'} ${row.lastCheckCode || ''}`">{{ $t(row.viewStatus || 'pending') }}</span>
            </td>
            <td class="text-xs" :title="`${row.lastCheckedAt || '—'} ${row.lastCheckCode || ''}`">
              <span :class="reportFreshness(row.lastCheckedAt, reportNow).tone">{{ reportFreshness(row.lastCheckedAt, reportNow).text }}</span>
            </td>
            <td class="font-medium">
              <span :class="uptimeColorClass(row.uptimeValue, slaTarget)" :title="$t('Uptime against current SLA target') + ': ' + slaTarget + '%'">{{ row.uptime }}</span>
              <span class="block h-1 w-full bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden mt-1">
                <span class="block h-full rounded-full" :class="uptimeBarClass(row.uptimeValue, slaTarget)" :style="{ width: `${Math.min(row.uptimeValue || 0, 100)}%` }" />
              </span>
            </td>
            <td class="text-xs" :class="errorBudgetTone(row.errorBudgetMinutes ?? null)">
              {{ row.errorBudgetMinutes === null || row.errorBudgetMinutes === undefined ? '—' : `${row.errorBudgetMinutes}m` }}
            </td>
            <td class="text-secondary">{{ row.downtime }}</td>
            <td class="text-secondary">{{ row.checks }}</td>
            <td class="text-secondary">{{ row.coverage }}</td>
            <template v-if="comparePeriod !== 'none'">
              <td class="text-secondary">{{ row.compareUptimeValue === null ? '—' : `${row.compareUptimeValue.toFixed(2)}%` }}</td>
              <td :class="uptimeDeltaClass(row.uptimeDelta ?? null)" class="font-medium">
                {{ row.uptimeDelta === null || row.uptimeDelta === undefined ? '—' : `${row.uptimeDelta > 0 ? '+' : ''}${row.uptimeDelta.toFixed(2)}` }}
              </td>
            </template>
          </tr>
        </tbody>
      </table>
      </div>
    </div>
  </div>
</template>
