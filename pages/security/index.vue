<template>
  <div class="page-container">
    <div class="flex flex-wrap justify-between items-start gap-3 mb-6">
      <div class="min-w-0">
        <h1 class="text-2xl font-bold text-gray-900 dark:text-gray-100">{{ $t('Security overview') }}</h1>
        <p class="text-gray-600 dark:text-gray-400">{{ $t('Grade, open findings and last scan for every monitor with security scanning on.') }}</p>
      </div>
      <NuxtLink to="/security-scan" class="btn btn-primary shrink-0" data-testid="security-scan-now">{{ $t('Scan now') }}</NuxtLink>
    </div>

    <div v-if="loading && !overview" class="card card-body py-8 text-center"><span class="text-secondary">{{ $t('Loading...') }}</span></div>
    <p v-else-if="error" role="alert" class="card card-body text-red-500">{{ error }}</p>
    <div v-else-if="overview && !overview.totals.monitors" class="card card-body" data-testid="security-overview-empty">
      <p class="text-secondary">{{ $t('No security monitors yet. Create a Website Security audit monitor to start recording scans.') }}</p>
      <div class="flex flex-wrap gap-2 mt-3">
        <NuxtLink to="/monitors/add?type=security-scan" class="btn btn-primary" data-testid="security-overview-create">{{ $t('Create a Website Security audit monitor') }}</NuxtLink>
        <NuxtLink to="/security-scan" class="btn btn-secondary">{{ $t('Scan now') }}</NuxtLink>
      </div>
    </div>
    <template v-else-if="overview">
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div class="stat-card"><div class="stat-label">{{ $t('Security monitors') }}</div><div class="stat-value" data-testid="security-total-monitors">{{ overview.totals.monitors }}</div></div>
        <div class="stat-card"><div class="stat-label">{{ $t('Open high or above') }}</div><div class="stat-value" :class="overview.totals.openHigh ? 'text-red-500' : 'text-tertiary'" data-testid="security-total-open-high">{{ overview.totals.openHigh }}</div></div>
        <div class="stat-card"><div class="stat-label">{{ $t('New in the last 7 days') }}</div><div class="stat-value" :class="overview.totals.newLast7d ? 'text-amber-500' : 'text-tertiary'">{{ overview.totals.newLast7d }}</div></div>
        <div class="stat-card"><div class="stat-label">{{ $t('Not scanned yet') }}</div><div class="stat-value text-tertiary">{{ overview.totals.monitors - overview.totals.scanned }}</div></div>
      </div>

      <div class="card card-body mb-4">
        <h2 class="section-title !mb-2">{{ $t('Grade distribution') }}</h2>
        <SecurityScanGradeBar :totals="overview.totals" />
      </div>

      <div class="card card-body">
        <div class="flex flex-wrap items-center gap-3 mb-3">
          <label class="flex items-center gap-2 text-sm text-toned">
            <input v-model="openHighOnly" type="checkbox" data-testid="security-open-high-only" />
            {{ $t('Only open high or above') }}
          </label>
          <label class="flex items-center gap-2 text-sm text-toned sm:ml-auto">{{ $t('Sort by') }}
            <CommonAppNativeSelect v-model="sort" class="select-field w-auto" :aria-label="$t('Sort by')" data-testid="security-sort">
              <option value="grade">{{ $t('Grade') }}</option>
              <option value="risk">{{ $t('Risk') }}</option>
              <option value="name">{{ $t('Name') }}</option>
            </CommonAppNativeSelect>
          </label>
        </div>
        <p v-if="overview.truncated" class="text-sm text-amber-500 mb-2">{{ $t('Showing the first {count} monitors.', { count: overview.totals.monitors }) }}</p>
        <p v-if="!visibleRows.length" class="text-secondary" data-testid="security-filter-empty">{{ $t('No monitors have open high-or-above findings.') }}</p>
        <!-- 手機：卡片清單（表格欄位太多，窄螢幕會被裁切） -->
        <ul v-if="visibleRows.length" class="sm:hidden divide-y divide-gray-200 dark:divide-gray-700" data-testid="security-overview-cards">
          <li v-for="row in visibleRows" :key="row.id" class="py-3 first:pt-0" data-testid="security-overview-card">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <NuxtLink :to="`/monitors/${row.id}#security`" class="link block truncate">{{ row.name }}</NuxtLink>
                <span v-if="row.host" class="block text-xs text-secondary truncate">{{ row.host }}</span>
              </div>
              <span class="shrink-0 whitespace-nowrap">
                <span v-if="row.grade" class="badge" :class="gradeBadge(row.grade)">{{ row.grade }}</span>
                <span v-else class="text-xs text-secondary">{{ $t('Not scanned') }}</span>
                <span v-if="row.score !== null" class="ml-1 text-xs text-secondary">{{ row.score }}/100</span>
              </span>
            </div>
            <div class="mt-2 flex flex-wrap items-center gap-1 text-xs">
              <span v-for="severity in visibleSeverities(row)" :key="severity" class="badge" :class="severityBadge(severity)">{{ $t(riskLabel(severity)) }} {{ row.openBySeverity[severity] }}</span>
              <span class="text-secondary">{{ row.lastScanAt ? formatTime(row.lastScanAt) : $t('Never') }}</span>
            </div>
          </li>
        </ul>
        <div v-if="visibleRows.length" class="hidden sm:block overflow-x-auto">
          <table class="table" data-testid="security-overview-table">
            <thead>
              <tr>
                <th>{{ $t('Monitor') }}</th>
                <th>{{ $t('Grade') }}</th>
                <th>{{ $t('Risk') }}</th>
                <th>{{ $t('Open findings') }}</th>
                <th class="hidden md:table-cell">{{ $t('New in the last 7 days') }}</th>
                <th class="hidden md:table-cell">{{ $t('Last scan') }}</th>
                <th class="hidden lg:table-cell">{{ $t('Status') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in visibleRows" :key="row.id" data-testid="security-overview-row" :data-monitor-id="row.id">
                <td class="min-w-0 max-w-[14rem]">
                  <NuxtLink :to="`/monitors/${row.id}#security`" class="link block truncate">{{ row.name }}</NuxtLink>
                  <span v-if="row.host" class="block text-xs text-secondary truncate">{{ row.host }}</span>
                </td>
                <td class="whitespace-nowrap">
                  <span v-if="row.grade" class="badge" :class="gradeBadge(row.grade)" data-testid="security-row-grade">{{ row.grade }}</span>
                  <span v-else class="text-xs text-secondary">{{ $t('Not scanned') }}</span>
                  <span v-if="row.score !== null" class="ml-1 text-xs text-secondary">{{ row.score }}/100</span>
                </td>
                <td class="whitespace-nowrap text-sm">{{ row.riskLevel ? $t(riskLabel(row.riskLevel)) : '—' }}</td>
                <td class="text-sm">
                  <span v-if="!openTotal(row)" class="text-secondary">0</span>
                  <span v-else class="flex flex-wrap gap-1">
                    <span v-for="severity in visibleSeverities(row)" :key="severity" class="badge" :class="severityBadge(severity)">
                      {{ $t(riskLabel(severity)) }} {{ row.openBySeverity[severity] }}
                    </span>
                  </span>
                </td>
                <td class="hidden md:table-cell text-sm">{{ row.newLast7d }}</td>
                <td class="hidden md:table-cell text-sm whitespace-nowrap" :title="row.lastScanAt || ''">{{ row.lastScanAt ? formatTime(row.lastScanAt) : $t('Never') }}</td>
                <td class="hidden lg:table-cell text-sm">{{ $t(statusLabel(row.status)) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import {
  SECURITY_OVERVIEW_SEVERITIES, filterSecurityOverview, sortSecurityOverview,
  type SecurityOverview, type SecurityOverviewRow, type SecurityOverviewSeverity, type SecurityOverviewSort,
} from '#shared/security-overview'
import { gradeBadgeClass, riskLabelKey, severityBadgeClass, statusLabelKey } from '~/utils/security-overview-ui'

definePageMeta({ middleware: ['auth'] })
const { t, locale } = (useI18n as any)()
const route = useRoute()
const router = useRouter()

const overview = ref<SecurityOverview | null>(null)
const loading = ref(false)
const error = ref('')
const openHighOnly = ref(route.query.openHigh === '1')
const sort = ref<SecurityOverviewSort>(['grade', 'risk', 'name'].includes(String(route.query.sort)) ? route.query.sort as SecurityOverviewSort : 'grade')

useHead({ title: computed(() => t('Security overview')) })

const visibleRows = computed(() => overview.value ? sortSecurityOverview(filterSecurityOverview(overview.value.monitors, { openHighOnly: openHighOnly.value }), sort.value) : [])
const gradeBadge = gradeBadgeClass
const severityBadge = severityBadgeClass
const riskLabel = riskLabelKey
const statusLabel = statusLabelKey
const openTotal = (row: SecurityOverviewRow) => SECURITY_OVERVIEW_SEVERITIES.reduce((sum, severity) => sum + row.openBySeverity[severity], 0)
const visibleSeverities = (row: SecurityOverviewRow): SecurityOverviewSeverity[] => SECURITY_OVERVIEW_SEVERITIES.filter(severity => row.openBySeverity[severity] > 0)
const formatTime = (iso: string) => new Intl.DateTimeFormat(locale.value || 'en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))

// 篩選／排序寫回網址，重新整理或分享連結時保持同一個畫面
watch([openHighOnly, sort], ([onlyHigh, sortValue]) => {
  const query = { ...route.query, openHigh: onlyHigh ? '1' : undefined, sort: sortValue === 'grade' ? undefined : sortValue }
  void router.replace({ query })
})

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const response = await $fetch<{ data: SecurityOverview }>('/api/v1/monitors/summary', { query: { view: 'security' } })
    overview.value = response.data
  } catch (caught: any) {
    error.value = caught?.data?.message || t('Could not load the security overview.')
  } finally { loading.value = false }
}
onMounted(load)
</script>
