<template>
  <div class="page-container">
    <div class="mb-6">
      <div class="flex items-center gap-2"><h1 class="text-2xl font-bold text-primary">{{ $t('dashMonitorOverview') }}</h1><CommonRuntimeHint /></div>
      <p class="text-secondary mt-1">{{ $t('dashHealthRecent') }}</p>
    </div>
    <!-- Header with Connection Status -->
    <div class="flex items-center justify-between mb-6">
      <div class="flex items-center gap-2">
        <button v-if="canEdit" class="btn btn-secondary" @click="openQuickAdd">
          <UIcon name="i-heroicons-bolt" class="w-4 h-4 mr-2" />
          {{ $t('Quick add') }}
        </button>
        <NuxtLink v-if="canEdit" to="/monitors/add" class="btn btn-primary">
          <UIcon name="i-heroicons-plus" class="w-4 h-4 mr-2" />
          {{ $t('Add New Monitor') }}
        </NuxtLink>
      </div>
      <div class="flex items-center gap-2 text-sm">
        <span
          class="w-2 h-2 rounded-full"
          :class="socketConnected ? 'bg-emerald-500 animate-pulse' : 'bg-red-500'"
        ></span>
        <span class="text-secondary">{{ socketConnected ? $t('Live') : $t('Offline') }}</span>
      </div>
    </div>

    <!-- Quick Stats -->
    <h2 v-if="!failedEmpty" class="section-title">{{ $t('dashQuickStats') }}</h2>
    <div v-if="!failedEmpty" class="grid grid-cols-2 md:grid-cols-6 gap-3 mb-5">
      <button type="button" class="stat-card w-full text-left cursor-pointer hover:ring-2 hover:ring-emerald-500/50" :aria-pressed="statusFilter === 'up'" @click="filterByStatus('up')">
        <div class="stat-label">{{ $t('Up') }}</div>
        <div class="stat-value" :class="stats.up > 0 ? 'text-emerald-500' : 'text-tertiary'">
          {{ stats.up }}
        </div>
      </button>
      <button type="button" class="stat-card w-full text-left cursor-pointer hover:ring-2 hover:ring-red-500/50" :aria-pressed="statusFilter === 'down'" @click="filterByStatus('down')">
        <div class="stat-label">{{ $t('Down') }}</div>
        <div class="stat-value" :class="stats.down > 0 ? 'text-red-500' : 'text-tertiary'">
          {{ stats.down }}
        </div>
      </button>
      <button type="button" class="stat-card w-full text-left cursor-pointer hover:ring-2 hover:ring-blue-500/50" :aria-pressed="statusFilter === 'maintenance'" @click="filterByStatus('maintenance')">
        <div class="stat-label">{{ $t('Maintenance') }}</div>
        <div class="stat-value" :class="stats.maintenance > 0 ? 'text-blue-500' : 'text-tertiary'">
          {{ stats.maintenance }}
        </div>
      </button>
      <button type="button" class="stat-card w-full text-left cursor-pointer hover:ring-2 hover:ring-gray-500/50" :aria-pressed="statusFilter === 'unknown'" @click="filterByStatus('unknown')">
        <div class="stat-label">{{ $t('Pending') }}</div>
        <div class="stat-value text-tertiary">{{ stats.unknown }}</div>
      </button>
      <button type="button" class="stat-card w-full text-left cursor-pointer hover:ring-2 hover:ring-gray-500/50" :aria-pressed="statusFilter === 'paused'" @click="filterByStatus('paused')">
        <div class="stat-label">{{ $t('Paused') }}</div>
        <div class="stat-value text-tertiary">{{ stats.paused }}</div>
      </button>
      <button type="button" class="stat-card w-full text-left cursor-pointer hover:ring-2 hover:ring-amber-500/50" :aria-pressed="statusFilter === 'stale'" @click="filterByStatus('stale')"><div class="stat-label">{{ $t('Stale') }}</div><div class="stat-value text-amber-500">{{stats.stale}}</div></button>
    </div>

    <!-- TLS certificate expiry overview -->
    <div v-if="expiringCerts.length" class="card card-body mb-6">
      <div class="flex items-center justify-between gap-3 mb-2">
        <h2 class="section-title !mb-0">{{ $t('dashCertificateExpiry') }}</h2>
        <span class="flex items-center gap-3 text-sm text-secondary">{{ $t('{count} with certificate data', { count: expiringCerts.length }) }}<NuxtLink to="/monitors/certificates" class="link" data-testid="cert-view-all">{{ $t('View all') }}</NuxtLink></span>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead><tr><th>{{ $t('Monitor') }}</th><th>{{ $t('Host') }}</th><th>{{ $t('Days left') }}</th><th>{{ $t('Issuer') }}</th></tr></thead>
          <tbody>
            <tr v-for="cert in expiringCerts.slice(0, 8)" :key="cert.id">
              <td><NuxtLink :to="`/monitors/${cert.id}`" class="link">{{ cert.name }}</NuxtLink></td>
              <td class="text-secondary text-sm">{{ cert.host || '—' }}</td>
              <td><span class="badge" :class="cert.daysRemaining < 14 ? 'badge-danger' : cert.daysRemaining < 30 ? 'badge-warning' : 'badge-success'">{{ cert.daysRemaining }}d</span></td>
              <td class="text-secondary text-sm max-w-xs truncate">{{ cert.issuer || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- D6：有風險的 SLO（燒太快、用完、剩不到 25%） -->
    <div v-if="sloRisk.length" class="card card-body mb-6" data-testid="slo-at-risk">
      <div class="flex items-center justify-between gap-3 mb-2">
        <h2 class="section-title !mb-0">{{ $t('SLOs at risk') }}</h2>
        <span class="text-sm text-secondary">{{ $t('{count} of {total} tracked SLOs', { count: sloRisk.length, total: sloTracked }) }}</span>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead><tr><th>{{ $t('Monitor') }}</th><th>SLO</th><th>{{ $t('Error budget left') }}</th><th>{{ $t('Burn rate (1 hour)') }}</th><th>{{ $t('Status') }}</th></tr></thead>
          <tbody>
            <tr v-for="row in sloRisk" :key="row.id" :data-slo-state="row.state">
              <td><NuxtLink :to="`/monitors/${row.id}`" class="link">{{ row.name }}</NuxtLink></td>
              <td class="text-sm tabular-nums">{{ row.target }}% · {{ $t('{days} days', { days: row.windowDays }) }}</td>
              <td class="tabular-nums" :class="row.remainingRatio <= 0 ? 'text-red-500' : row.remainingRatio < 0.25 ? 'text-amber-500' : ''">{{ Math.max(0, Math.round(row.remainingRatio * 100)) }}% · {{ formatBudget(Math.max(0, row.remainingMs)) }}</td>
              <td class="text-sm tabular-nums">{{ row.burnRate1h === null ? '—' : `${row.burnRate1h}×` }}</td>
              <td><span class="badge" :class="row.state === 'exhausted' ? 'badge-danger' : 'badge-warning'">{{ $t(row.state === 'exhausted' ? 'Budget exhausted' : row.state === 'fast-burn' ? 'Burning fast' : 'Low budget') }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Search and Filter Bar -->
    <div class="card card-body mb-6">
      <div class="flex flex-col md:flex-row gap-4">
        <div class="flex-1 relative">
          <UIcon name="i-heroicons-magnifying-glass" class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-tertiary" />
          <input
            v-model="searchQuery"
            type="text"
            class="input-field !pl-10"
            :placeholder="$t('dashSearchMonitors')" :aria-label="$t('dashSearchMonitors')" data-search-input maxlength="200"
          />
        </div>
        <div class="grid grid-cols-2 gap-2 sm:flex">
          <CommonAppNativeSelect v-model="statusFilter" class="select-field" :aria-label="$t('Status filter')">
            <option value="all">{{ $t('dashAllStatus') }}</option>
            <option value="up">{{ $t('Up') }}</option>
            <option value="down">{{ $t('Down') }}</option>
            <option value="maintenance">{{ $t('Maintenance') }}</option>
            <option value="unknown">{{ $t('Pending') }}</option>
            <option value="paused">{{ $t('Paused') }}</option><option value="stale">{{ $t('Stale') }}</option>
          </CommonAppNativeSelect>
          <CommonAppNativeSelect v-model="groupFilter" class="select-field" :aria-label="$t('Group filter')" data-testid="dashboard-group-filter">
            <option value="">{{ $t('dashAllGroups') }}</option>
            <option v-for="group in groups" :key="group.id" :value="String(group.id)">{{ group.name }}</option>
          </CommonAppNativeSelect>
          <!-- 類型清單與 /monitors 共用（utils/monitor-type-meta），不寫死 -->
          <CommonAppNativeSelect v-model="typeFilter" class="select-field col-span-2 sm:col-span-1" :aria-label="$t('Monitor type')" data-testid="dashboard-type-filter">
            <option value="all">{{ $t('dashAllTypes') }}</option>
            <option v-for="option in typeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </CommonAppNativeSelect>
        </div>
      </div>
    </div>

    <!-- Monitor List -->
    <div class="flex items-center justify-between mb-4">
      <h2 class="section-title !mb-0">{{ $t('Monitors') }} <span v-if="!failedEmpty">({{ stats.total }})</span></h2>
      <div class="flex items-center gap-2">
        <button
          @click="viewMode = 'grid'" :aria-label="$t('Grid view')"
          class="p-2 rounded view-toggle"
          :class="viewMode === 'grid' ? 'active' : ''"
        >
          <UIcon name="i-heroicons-squares-2x2" class="w-5 h-5" />
        </button>
        <button
          @click="viewMode = 'list'" :aria-label="$t('List view')"
          class="p-2 rounded view-toggle"
          :class="viewMode === 'list' ? 'active' : ''"
        >
          <UIcon name="i-heroicons-list-bullet" class="w-5 h-5" />
        </button>
      </div>
    </div>

    <p v-if="error" role="alert">{{ $t('Unable to load monitors.') }} <button type="button" class="link ml-1" :disabled="pending" @click="refresh()">{{ $t('Retry') }}</button></p>
    <MonitorPagination v-if="!failedEmpty" :count="monitors.length" :total="filteredTotal" :page="pageNumber" :page-count="pageCount" :page-size="pageSize"
      :can-back="canBack" :has-more="!!page?.hasMore" :loading="pending" @back="back" @next="next" @first="first" @update:page-size="pageSize = $event" />
    <div v-if="pending" class="text-center py-8">
      <div class="spinner w-8 h-8 mx-auto"></div>
      <p class="text-secondary mt-2">{{ $t('Loading monitors...') }}</p>
    </div>
    <div v-else-if="!failedEmpty && filteredMonitors.length === 0" class="card card-body text-center text-secondary py-8">
      <template v-if="monitors.length === 0">
        {{ $t('No monitors yet. Click "Add New Monitor" to create one.') }}
      </template>
      <template v-else>
        {{ $t('No monitors match your filters.') }}
        <button @click="clearFilters" class="link ml-1">{{ $t('Clear filters') }}</button>
      </template>
    </div>

    <!-- Grid View -->
    <div v-else-if="viewMode === 'grid'" class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      <NuxtLink
        v-for="monitor in filteredMonitors"
        :key="monitor.id"
        :to="`/monitors/${monitor.id}`"
        class="card card-body card-interactive cursor-pointer group"
      >
        <div class="flex items-center justify-between mb-2">
          <span class="font-semibold text-primary group-hover:text-emerald-500 transition-colors">{{ monitor.name }}</span>
          <span :class="getMonitorStatusClass(monitor)" class="badge">
            {{ getMonitorStatusText(monitor) }}
          </span>
        </div>
        <div class="text-sm text-secondary mb-1">
          <span class="font-medium">{{ $t(getMonitorTypeMeta(monitor.type).label) }}</span>
          <span v-if="monitor.url" class="ml-2 truncate block">{{ monitor.url }}</span>
          <span v-else-if="monitor.hostname" class="ml-2">{{ monitor.hostname }}{{ monitor.port ? `:${monitor.port}` : '' }}</span>
        </div>
        <div class="flex items-center justify-between text-xs text-tertiary mb-2">
          <span v-if="getLatestPing(monitor)">{{ ['website-security-audit','site-audit','security-scan'].includes(monitor.type) ? $t('Score') : $t('Response') }}: {{ getLatestPing(monitor) }}{{ ['website-security-audit','site-audit','security-scan'].includes(monitor.type) ? '/100' : 'ms' }}</span>
          <span v-else>{{ ['website-security-audit','site-audit','security-scan'].includes(monitor.type) ? $t('Score') : $t('Response') }}: —</span>
          <span :title="$t('Recent uptime (24h, or 30d when there is no 24h data)')">{{ uptimeLabel(monitor.id) }}</span>
        </div>
        <div v-if="canEdit" class="mt-3 flex items-center gap-2" @click.prevent>
          <button
            v-if="monitor.active"
            class="action-btn"
            :aria-label="$t('Pause {name}', { name: monitor.name })"
            :title="$t('Pause')"
            @click.stop="pauseMonitor(monitor.id)"
          >
            <UIcon name="i-heroicons-pause" class="w-4 h-4" />
          </button>
          <button
            v-else
            class="action-btn action-btn-success"
            :aria-label="$t('Resume {name}', { name: monitor.name })"
            :title="$t('Resume')"
            @click.stop="resumeMonitor(monitor.id)"
          >
            <UIcon name="i-heroicons-play" class="w-4 h-4" />
          </button>
          <NuxtLink :to="`/monitors/${monitor.id}/edit`" class="action-btn action-btn-info" :title="$t('Edit')" @click.stop>
            <UIcon name="i-heroicons-pencil" class="w-4 h-4" />
          </NuxtLink>
        </div>
        <div class="mt-auto flex items-center gap-0.5">
          <div
            v-for="(beat, i) in getRecentHeartbeats(monitor)"
            :key="i"
            class="h-6 w-1.5 rounded-full transition-all"
            :class="getHeartbeatClass(beat)"
            :title="beat ? `${formatUtc(beat.time)} - ${beat.ping || 0}ms UTC` : $t('No data')"
          ></div>
        </div>
      </NuxtLink>
    </div>

    <!-- List View -->
    <div v-else class="card overflow-x-auto">
      <table class="table">
        <thead>
          <tr>
            <th>{{ $t('Status') }}</th>
            <th>{{ $t('Name') }}</th>
            <th>{{ $t('Type') }}</th>
            <th>{{ $t('Target') }}</th>
            <th>{{ $t('Response') }}</th>
            <th>{{ $t('Recent checks') }}</th>
            <th class="text-right">{{ $t('Actions') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="monitor in filteredMonitors" :key="monitor.id" class="hover-row">
            <td>
              <span :class="getMonitorStatusClass(monitor)" class="badge">
                {{ getMonitorStatusText(monitor) }}
              </span>
            </td>
            <td>
              <NuxtLink :to="`/monitors/${monitor.id}`" class="link font-medium">
                {{ monitor.name }}
              </NuxtLink>
            </td>
            <td class="text-secondary text-sm whitespace-nowrap">{{ $t(getMonitorTypeMeta(monitor.type).label) }}</td>
            <td class="text-secondary text-sm max-w-xs truncate">
              {{ monitor.url || monitor.hostname || '-' }}
            </td>
            <td class="text-secondary">
              <div>{{ getLatestPing(monitor) ? `${getLatestPing(monitor)}${['website-security-audit','site-audit','security-scan'].includes(monitor.type) ? '/100' : 'ms'}` : '-' }}</div>
              <div class="text-xs">{{ uptimeLabel(monitor.id) }}</div>
            </td>
            <td>
              <div class="flex items-center gap-1">
                <div
                  v-for="(beat, i) in getRecentHeartbeats(monitor, 10)"
                  :key="i"
                  class="h-4 w-1 rounded-full"
                  :class="getHeartbeatClass(beat)"
                ></div>
              </div>
            </td>
            <td class="text-right">
              <div v-if="canEdit" class="flex items-center justify-end gap-1">
                <button
                  v-if="monitor.active"
                  @click.prevent="pauseMonitor(monitor.id)"
                  class="action-btn"
                  :title="$t('Pause')"
                >
                  <UIcon name="i-heroicons-pause" class="w-4 h-4" />
                </button>
                <button
                  v-else
                  @click.prevent="resumeMonitor(monitor.id)"
                  class="action-btn action-btn-success"
                  :title="$t('Resume')"
                >
                  <UIcon name="i-heroicons-play" class="w-4 h-4" />
                </button>
                <NuxtLink
                  :to="`/monitors/${monitor.id}/edit`"
                  class="action-btn action-btn-info"
                  :title="$t('Edit')"
                >
                  <UIcon name="i-heroicons-pencil" class="w-4 h-4" />
                </NuxtLink>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <!-- Important Events -->
    <p v-if="eventsError" role="alert" class="text-sm text-red-400 mb-3">
      {{ eventsError?.data?.message || eventsError?.message || $t('Unable to load events') }}
      <button type="button" class="link ml-2" @click="refreshEvents()">{{ $t('Retry') }}</button>
    </p>
    <details class="card mt-6 mb-6">
      <summary class="p-4 flex flex-wrap items-center justify-between gap-2 cursor-pointer">
        <h3 class="text-lg font-semibold text-primary">{{ $t('Important Events') }}</h3>
        <div v-if="eventData && !eventsError" class="flex flex-wrap items-center gap-2 text-xs" :aria-label="$t('Dashboard event summary')">
          <span class="badge badge-danger">{{ $t('Down') }}: {{ eventSummary.downCount }}</span>
          <span class="badge badge-warning">{{ $t('Maintenance') }}: {{ eventSummary.maintenanceCount }}</span>
          <span v-if="eventSummary.lastDownAt" class="text-secondary">{{ $t('Last down (UTC)') }}: {{ eventSummary.lastDownAt }}</span>
        </div>
        <span v-else-if="eventsPending" class="text-sm text-secondary">{{ $t('Loading…') }}</span>
      </summary>
      <div v-if="eventData && !eventsError" class="px-4 pb-2 flex flex-wrap items-center gap-2">
        <CommonAppNativeSelect v-model="eventFilter" :aria-label="$t('Filter dashboard events by status')" class="select-field w-40">
          <option value="all">{{ $t('All statuses') }}</option>
          <option value="down">{{ $t('Down') }}</option>
          <option value="maintenance">{{ $t('Maintenance') }}</option>
          <option value="up">{{ $t('Up') }}</option>
        </CommonAppNativeSelect>
        <input v-model="eventQuery" type="search" class="input-field max-w-xs" :aria-label="$t('Search dashboard events')" :placeholder="$t('Search message or code')">
        <span class="text-sm text-secondary">{{ filteredEvents.length }} / {{ importantHeartbeats.length }} {{ $t('events') }}</span>
      </div>
      <div class="overflow-x-auto max-h-64">
        <table class="table">
          <thead>
            <tr>
              <th>{{ $t('Name') }}</th>
              <th>{{ $t('Status') }}</th>
              <th>{{ $t('DateTime') }}</th>
              <th>{{ $t('Message') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(beat, index) in filteredEvents" :key="index" class="hover-row">
              <td>
                <NuxtLink :to="`/monitors/${beat.monitorId}`" class="link">
                  {{ beat.monitorName || getMonitorName(Number(beat.monitorId)) }}
                </NuxtLink>
              </td>
              <td>
                <span :class="getStatusClass(beat.status)">
                  {{ getStatusText(beat.status) }}
                </span>
              </td>
              <td class="text-secondary">
                <ClientOnly>
                  {{ formatDateTime(beat.time) }}
                  <template #fallback>{{ formatUtc(beat.time) }}</template>
                </ClientOnly>
              </td>
              <td class="text-secondary max-w-xs truncate">{{ beat.msg || '-' }}</td>
            </tr>
            <tr v-if="!filteredEvents.length && eventData && !eventsError">
              <td colspan="4" class="text-center text-tertiary py-8">
                <UIcon name="i-heroicons-check-circle" class="w-8 h-8 mx-auto mb-2 text-emerald-500" />
                <p>{{ eventFilter !== 'all' || eventQuery.trim() ? $t('No events match these filters') : $t('No recent status changes recorded') }}</p>
                <button v-if="eventFilter !== 'all' || eventQuery.trim()" type="button" class="link mt-2" @click="resetEventFilters()">{{ $t('Reset filters') }}</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>

  </div>

  <!-- Quick add: one URL, sensible defaults, advanced form still available -->
  <div v-if="quickAddOpen" class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" @click.self="quickAddOpen = false">
    <form class="card w-full max-w-lg p-6 space-y-4" @submit.prevent="submitQuickAdd">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h2 class="text-lg font-semibold text-highlighted">{{ $t('Add a monitor in seconds') }}</h2>
          <p class="text-sm text-toned mt-1">{{ $t('We’ll check every 60s and keep the defaults simple. Use the full form for assertions and notifications.') }}</p>
        </div>
        <button type="button" class="text-toned hover:text-highlighted text-xl leading-none" :aria-label="$t('Close')" @click="quickAddOpen = false">&times;</button>
      </div>
      <label class="block">
        <span class="text-sm text-toned">{{ $t('Website URL') }}</span>
        <input v-model="quickAddUrl" type="url" inputmode="url" required maxlength="8192" autofocus
          placeholder="https://example.com" :aria-label="$t('Website URL')" class="input-field mt-1" />
      </label>
      <p class="text-sm text-toned">{{ $t('Name:') }} <strong class="text-highlighted">{{ quickAddName || '—' }}</strong></p>
      <p v-if="quickAddError" role="alert" class="text-sm text-red-400">{{ quickAddError }}</p>
      <div class="flex flex-wrap justify-end gap-2">
        <NuxtLink to="/monitors/add" class="btn btn-secondary">{{ $t('Advanced setup') }}</NuxtLink>
        <button type="button" class="btn btn-secondary" @click="quickAddOpen = false">{{ $t('Cancel') }}</button>
        <button type="submit" class="btn btn-primary" :disabled="quickAddBusy || !quickAddName">
          {{ quickAddBusy ? $t('Adding…') : $t('Add monitor') }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { MONITOR_FILTER_TYPES, getMonitorTypeMeta } from '~/utils/monitor-type-meta'
import { formatBudget } from '#shared/slo'
import { filterHeartbeatEvents, summarizeHeartbeatEvents, type HeartbeatEventFilter } from '~/utils/heartbeat-events'
const { canEdit } = useWorkspace()
const { t } = (useI18n as any)()
import dayjs from 'dayjs'

definePageMeta({
  middleware: ['auth']
})

// Socket connection
const { $socket } = useNuxtApp()
const socketConnected = ref(false)
const heartbeatsMap = ref<Record<number, any[]>>({})
// Hydration must not depend on wall-clock time; the browser fills this after mount.
const renderNow = ref<number | null>(null)
let socket:any=null

// Quick add (UptimeRobot-style single URL flow)
const toast = useToast()
const sloRisk = ref<Array<{ id: number; name: string; target: number; windowDays: number; state: string; remainingRatio: number; remainingMs: number; burnRate1h: number | null }>>([])
const sloTracked = ref(0)
const expiringCerts = ref<Array<{ id: number; name: string; host: string; daysRemaining: number; issuer: string; valid: boolean }>>([])
const quickAddOpen = ref(false)
const quickAddUrl = ref('')
const quickAddBusy = ref(false)
const quickAddError = ref('')
const quickAddName = computed(() => {
  try {
    const url = new URL(quickAddUrl.value.trim())
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) return ''
    const path = url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '')
    return `${url.hostname.replace(/^www\./, '')}${path}`.slice(0, 200)
  } catch {
    return ''
  }
})
function openQuickAdd() {
  quickAddUrl.value = ''
  quickAddError.value = ''
  quickAddOpen.value = true
}
async function submitQuickAdd() {
  if (!quickAddName.value) {
    quickAddError.value = t('Enter a valid http(s) URL.')
    return
  }
  quickAddBusy.value = true
  quickAddError.value = ''
  try {
    await $fetch('/api/v1/monitors', {
      method: 'POST',
      body: {
        name: quickAddName.value,
        type: 'http',
        url: quickAddUrl.value.trim(),
        interval: 60,
        timeout: 10,
        method: 'GET',
        active: true,
      },
    })
    quickAddOpen.value = false
    toast.add({ title: t('Monitor added'), description: t('{name} is checked every 60 seconds.', { name: quickAddName.value }), color: 'success' })
    await refresh()
  } catch (error: any) {
    quickAddError.value = error?.data?.message || error?.message || t('Could not add monitor.')
  } finally {
    quickAddBusy.value = false
  }
}

// View state
const viewMode = ref<'grid' | 'list'>('grid')
const searchQuery = ref('')
const statusFilter = ref('all')
const typeFilter = ref('all')
const groups=ref<any[]>([]),groupFilter=ref('')

const {monitors,pending,error,page,summary:stats,filteredTotal,pageNumber,pageCount,pageSize,next,back,first,canBack,refresh}=useMonitorPageForDashboard()
const failedEmpty = computed(() => !!error && monitors.value.length === 0)
function useMonitorPageForDashboard(){const result=useMonitorPage();watch(searchQuery,value=>result.search.value=value);watch(statusFilter,value=>result.status.value=value);watch(typeFilter,value=>result.type.value=value);watch(groupFilter,value=>result.group.value=value);return result}
// 所有監控類型（翻譯後依名稱排序）
const typeOptions=computed(()=>MONITOR_FILTER_TYPES.map(option=>({value:option.value,label:t(option.label)})).sort((a,b)=>a.label.localeCompare(b.label)))
const monitorsWithLiveData=computed(()=>monitors.value.map((m:any)=>{const beats=heartbeatsMap.value[m.id]||m.heartbeats||[],latest=beats[0],now=renderNow.value??0,fresh=latest&&now-new Date(latest.time).getTime()<=Math.max(m.interval*2,m.interval+m.timeout)*1000;return {...m,viewStatus:!m.active?'paused':!latest?'pending':!fresh?'stale':latest.status===1?'up':latest.status===0?'down':latest.status===3?'maintenance':'pending',heartbeats:beats}}))
onMounted(async()=>{
  try{const result=await $fetch<any>('/api/v1/groups');groups.value=Array.isArray(result)?result:(result?.data?.groups||[])}catch{groups.value=[]}
  try{const result=await $fetch<any>('/api/v1/monitors/certificates',{query:{limit:50}});expiringCerts.value=result?.data||[]}catch{expiringCerts.value=[]}
  try{const result=await $fetch<any>('/api/v1/monitors/summary',{query:{slo:'true'}});sloRisk.value=result?.data?.slo?.atRisk||[];sloTracked.value=result?.data?.slo?.tracked||0}catch{sloRisk.value=[]}
})
const filteredMonitors=computed(()=>monitorsWithLiveData.value)
const {data:eventData,pending:eventsPending,error:eventsError,refresh:refreshEvents}=await useFetch<any>('/api/v1/monitors/events',{headers:useRequestHeaders(['cookie'])})
let historySequence=0
watch(monitors,async rows=>{
  if(import.meta.server)return
  const sequence=++historySequence,ids=rows.map((row:any)=>row.id),previous=heartbeatsMap.value,nextMap:Record<number,any[]>={};socket?.emit('subscribe_monitors',ids)
  for(const row of rows){const old=previous[row.id]||[],incoming=row.heartbeats||[];nextMap[row.id]=old[0]?.id&&(!incoming[0]?.id||BigInt(old[0].id)>=BigInt(incoming[0].id))?old:incoming}
  heartbeatsMap.value=nextMap
  if(!ids.length)return
  let response:any;try{response=await $fetch<any>('/api/v1/monitors/recent-heartbeats',{query:{ids:ids.join(','),limit:20}})}catch{return}
  if(sequence!==historySequence||ids.join(',')!==monitors.value.map((row:any)=>row.id).join(','))return
  for(const id of ids){const live=heartbeatsMap.value[id]||[],seen=new Set(live.map((beat:any)=>beat.id));heartbeatsMap.value[id]=[...live,...(response.data[id]||[]).filter((beat:any)=>!seen.has(beat.id))].sort((a:any,b:any)=>BigInt(a.id)>BigInt(b.id)?-1:1).slice(0,20)}
},{flush:'post',immediate:true})
// Uptime percentages (UptimeRobot-style overview), with a 30d fallback for
// monitors that have no observations in the last 24 hours (e.g. paused demos).
const uptimeMap = reactive<Record<string, number | null>>({})
const uptime30Map = reactive<Record<string, number | null>>({})
let uptimeSequence = 0
watch(monitors, async rows => {
  if (import.meta.server || !rows.length) return
  const sequence = ++uptimeSequence
  const ids = rows.map((row: any) => row.id).join(',')
  const [day, month] = await Promise.allSettled([
    $fetch<any>('/api/v1/monitors/uptime-batch', { query: { ids, period: '24h' } }),
    $fetch<any>('/api/v1/monitors/uptime-batch', { query: { ids, period: '30d' } }),
  ])
  if (sequence !== uptimeSequence) return
  if (day.status === 'fulfilled') Object.assign(uptimeMap, day.value?.data || {})
  if (month.status === 'fulfilled') Object.assign(uptime30Map, month.value?.data || {})
}, { flush: 'post', immediate: true })
function uptimeLabel(id: number) {
  const day = uptimeMap[String(id)]
  if (typeof day === 'number' && Number.isFinite(day)) return `24h: ${day.toFixed(2)}%`
  const month = uptime30Map[String(id)]
  if (typeof month === 'number' && Number.isFinite(month)) return `30d: ${month.toFixed(2)}%`
  return '24h: —'
}

const filterByStatus = (status: string) => {
  statusFilter.value = statusFilter.value === status ? 'all' : status
}

const clearFilters = () => {
  searchQuery.value = ''
  statusFilter.value = 'all'
  typeFilter.value = 'all'
  groupFilter.value = ''
}

const getLatestStatus = (monitor: any) => {
  if(monitor.viewStatus==='stale')return 2
  const heartbeats = heartbeatsMap.value[monitor.id] || monitor.heartbeats || []
  return heartbeats[0]?.status ?? -1
}

const getLatestPing = (monitor: any) => {
  const heartbeats = heartbeatsMap.value[monitor.id] || monitor.heartbeats || []
  return heartbeats[0]?.ping || null
}

const getMonitorName = (monitorId: number) => {
  const monitor = monitors.value.find((m: any) => m.id === monitorId)
  return monitor?.name || t('Monitor {id}', { id: monitorId })
}

const importantHeartbeats=computed<any[]>(()=>eventData.value?.data||[])
const eventFilter=ref<HeartbeatEventFilter>('all'),eventQuery=ref('')
function resetEventFilters(){eventFilter.value='all';eventQuery.value=''}
const filteredEvents=computed(()=>filterHeartbeatEvents(importantHeartbeats.value,eventFilter.value,eventQuery.value))
const eventSummary=computed(()=>summarizeHeartbeatEvents(importantHeartbeats.value))

const formatDateTime = (time: string) => {
  return dayjs(time).format('YYYY-MM-DD HH:mm:ss')
}
// Deterministic SSR fallback; the browser replaces it with the local-time format.
const formatUtc = (time: string) => {
  const date = new Date(time)
  return Number.isNaN(date.getTime()) ? '—' : date.toISOString().slice(0, 19).replace('T', ' ')
}

const getStatusClass = (status: number) => {
  switch (status) {
    case 1: return 'badge badge-success'
    case 0: return 'badge badge-danger'
    case 3: return 'badge badge-info'
    default: return 'badge'
  }
}

const getStatusText = (status: number) => {
  switch (status) {
    case 1: return t('UP')
    case 0: return t('DOWN')
    case 3: return t('MAINTENANCE')
    default: return t('UNKNOWN')
  }
}

const getMonitorStatusClass = (monitor: any) => {
  if (!monitor.active) return 'bg-gray-700 text-gray-400'
  if (monitor.viewStatus === 'stale') return 'badge-warning'
  const status = getLatestStatus(monitor)
  switch (status) {
    case 1: return 'badge-success'
    case 0: return 'badge-danger'
    case 3: return 'badge-info'
    default: return 'bg-gray-700 text-gray-400'
  }
}

const getMonitorStatusText = (monitor: any) => {
  if (!monitor.active) return t('PAUSED')
  if(monitor.viewStatus==='stale')return t('STALE')
  const status = getLatestStatus(monitor)
  switch (status) {
    case 1: return t('UP')
    case 0: return t('DOWN')
    case 3: return t('MAINTENANCE')
    default: return t('PENDING')
  }
}

const getRecentHeartbeats = (monitor: any, count: number = 20) => {
  const beats = heartbeatsMap.value[monitor.id] || monitor.heartbeats || []
  const result = []
  for (let i = 0; i < count; i++) {
    result.push(beats[i] || null)
  }
  return result.reverse()
}

const getHeartbeatClass = (beat: any) => {
  if (!beat) return 'bg-gray-700'
  switch (beat.status) {
    case 1: return 'bg-emerald-500'
    case 0: return 'bg-red-500'
    case 3: return 'bg-blue-500'
    default: return 'bg-gray-500'
  }
}

// Pause/Resume actions
const pauseMonitor = async (id: number) => {
  try {
    await $fetch(`/api/v1/monitors/${id}/pause`, { method: 'POST' })
    refresh()
  } catch (e: any) {
    console.error('Failed to pause monitor:', e)
  }
}

const resumeMonitor = async (id: number) => {
  try {
    await $fetch(`/api/v1/monitors/${id}/resume`, { method: 'POST' })
    refresh()
  } catch (e: any) {
    console.error('Failed to resume monitor:', e)
  }
}

// WebSocket setup


onMounted(() => {
  if ($socket) {
    socket = $socket.connect()
    socketConnected.value=!!socket?.connected
    if(socket?.connected)socket.emit('subscribe_monitors',monitors.value.map((monitor:any)=>monitor.id))

    socket?.on('connect', () => {
      socketConnected.value = true
      console.log('[Dashboard] Socket connected')

      // Subscribe to monitor updates
      socket?.emit('subscribe_monitors',monitors.value.map((monitor:any)=>monitor.id))
    })

    socket?.on('disconnect', () => {
      socketConnected.value = false
      console.log('[Dashboard] Socket disconnected')
    })

    // Handle heartbeat updates
    socket?.on('heartbeat', (data: any) => {
      console.log('[Dashboard] Heartbeat received:', data)
      const { monitorId, heartbeat } = data
      if(!monitors.value.some((monitor:any)=>monitor.id===monitorId))return
      const current=heartbeatsMap.value[monitorId]?.[0]
      try{if(current?.id&&BigInt(heartbeat.id)<=BigInt(current.id))return}catch{}


      if (!heartbeatsMap.value[monitorId]) {
        heartbeatsMap.value[monitorId] = []
      }

      // Add new heartbeat at the beginning
      heartbeatsMap.value[monitorId].unshift(heartbeat)

      // Keep only last 100 heartbeats
      if (heartbeatsMap.value[monitorId].length > 100) {
        heartbeatsMap.value[monitorId] = heartbeatsMap.value[monitorId].slice(0, 100)
      }
    })

    // Handle heartbeat list (bulk update)
    socket?.on('heartbeatList', (data: any) => {
      const { monitorId, heartbeats, overwrite } = data
      if (overwrite) {
        heartbeatsMap.value[monitorId] = heartbeats
      } else {
        heartbeatsMap.value[monitorId] = [...heartbeats, ...(heartbeatsMap.value[monitorId] || [])]
      }
    })

    // Handle monitor status change
    socket?.on('monitorStatus', (data: any) => {
      console.log('[Dashboard] Monitor status changed:', data)
      refresh()
    })
  }

  // Initialize heartbeats from fetched data
  monitors.value.forEach((m: any) => {
    if (m.heartbeats) {
      heartbeatsMap.value[m.id] = m.heartbeats
    }
  })
})

// Auto-refresh interval reference
let refreshInterval: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  renderNow.value = Date.now()
  // Auto-refresh every 30 seconds as fallback
  refreshInterval=setInterval(()=>{renderNow.value=Date.now();refresh();refreshEvents()},15000)
})

onUnmounted(() => {
  if (socket) {
    socket.emit('unsubscribe_monitors')
    $socket?.disconnect()
  }
  if (refreshInterval) {
    clearInterval(refreshInterval)
  }
})
</script>
