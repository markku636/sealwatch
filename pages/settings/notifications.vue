<script setup lang="ts">
import { deliveryErrorInfo } from '~/utils/notification-error'
definePageMeta({middleware:['auth']})
const toast=useToast()
const { t } = (useI18n as any)()
const platformAdmin=ref(false)
// TLS Certificate Expiry Notification Settings
const tlsExpiryDays = ref<number[]>([7, 14, 21])
const newTlsExpiryDay = ref<number | null>(null)

async function fetchAlertDelay() {
  try {
    const settings = await $fetch<any>('/api/settings/general')
    alertDelay.value = Number(settings?.alertDelayMinutes) || 0
  } catch { /* default 0 */ }
}

async function saveAlertDelay() {
  try {
    await $fetch('/api/settings/general', { method: 'POST', body: { alertDelayMinutes: alertDelay.value } })
    toast.add({ title: t('Success'), description: t('Alert delay saved'), color: 'success' })
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to save alert delay'), color: 'error' })
  }
}

async function fetchTlsExpirySettings() {
  try {
    const settings = await $fetch('/api/v1/settings/tls-expiry') as any
    if (settings?.days) {
      tlsExpiryDays.value = settings.days
    }
  } catch {
    // Use defaults if not found
  }
}

function addTlsExpiryDay() {
  if (newTlsExpiryDay.value && newTlsExpiryDay.value > 0 && !tlsExpiryDays.value.includes(newTlsExpiryDay.value)) {
    tlsExpiryDays.value.push(newTlsExpiryDay.value)
    tlsExpiryDays.value.sort((a, b) => a - b)
    newTlsExpiryDay.value = null
  }
}

function removeTlsExpiryDay(day: number) {
  tlsExpiryDays.value = tlsExpiryDays.value.filter(d => d !== day)
}

async function saveTlsExpirySettings() {
  try {
    await $fetch('/api/v1/settings/tls-expiry', { method: 'PUT', body: { days: tlsExpiryDays.value } })
    toast.add({ title: t('Success'), description: t('TLS expiry settings saved'), color: 'success' })
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to save settings'), color: 'error' })
  }
}
onMounted(async()=>{
  await fetchTlsExpirySettings()
  await fetchAlertDelay()
  platformAdmin.value=!!(await $fetch<{data?:{platformAdmin?:boolean}}>('/api/auth/session')).data?.platformAdmin
  if (platformAdmin.value) { await fetchOutbox(); await loadChannelHealth() }
  await loadChannels()
})
// Delivery log (platform admin only)
const alertDelay = ref(0)
const outbox = ref<any[]>([])
const outboxStatus = ref('')
const outboxSearch = ref('')
const outboxEvent = ref('')
const outboxSummary = ref<Record<string, number>>({})
const retryingDelivery = ref('')
const retryingAll = ref(false)
const cleanupDays = ref(90)
const cleanupPreview = ref<number | null>(null)
const cleaning = ref(false)
async function previewCleanup(): Promise<void> {
  try {
    const res = await $fetch<any>('/api/v1/notifications/outbox/cleanup', { method: 'POST', body: { olderThanDays: cleanupDays.value } })
    cleanupPreview.value = res?.data?.matched ?? 0
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error?.data?.message || t('Preview failed'), color: 'error' })
  }
}
async function cleanupOld(): Promise<void> {
  if (!cleanupPreview.value || cleaning.value) return
  cleaning.value = true
  try {
    const res = await $fetch<any>('/api/v1/notifications/outbox/cleanup', { method: 'POST', body: { olderThanDays: cleanupDays.value, confirm: 'CLEAN' } })
    toast.add({ title: t('Cleanup done'), description: t('Deleted {count} old deliveries (max 1000).', { count: res?.data?.deleted ?? 0 }), color: 'success' })
    cleanupPreview.value = null
    await Promise.all([fetchOutbox(), loadChannelHealth()])
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error?.data?.message || t('Cleanup failed'), color: 'error' })
  } finally { cleaning.value = false }
}
async function retryAllDead(): Promise<void> {
  if (retryingAll.value) return
  retryingAll.value = true
  try {
    const result = await $fetch<any>('/api/v1/notifications/outbox/retry-dead', { method: 'POST' })
    toast.add({ title: t('Retry queued'), description: t('Queued {count} deliveries (max 100 per batch).', { count: result?.data?.queued ?? 0 }), color: 'success' })
    await Promise.all([fetchOutbox(), loadChannelHealth()])
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error?.data?.message || t('Could not retry failed deliveries'), color: 'error' })
  } finally {
    retryingAll.value = false
  }
}
const channels = ref<any[]>([])
const testingAll = ref(false)
const testResults = ref<Array<{ name: string; ok: boolean; message: string }>>([])
const channelHealth = ref<any[]>([])
async function toggleChannel(row: any): Promise<void> {
  const next = row.active !== false ? false : true
  try {
    await $fetch(`/api/v1/notifications/${row.id}`, { method: 'PUT', body: { active: next } })
    toast.add({ title: next ? t('Channel enabled') : t('Channel muted'), color: 'success' })
    await Promise.all([loadChannels(), loadChannelHealth()])
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error?.data?.message || t('Could not change channel'), color: 'error' })
  }
}
async function loadChannelHealth(): Promise<void> {
  if (!platformAdmin.value) return
  try {
    const res = await $fetch<any>('/api/v1/notifications/health')
    channelHealth.value = res?.data || []
  } catch { channelHealth.value = [] }
}
async function exportOutbox(): Promise<void> {
  try {
    const csv = await $fetch<string>('/api/v1/notifications/outbox/export', {
      query: {
        status: outboxStatus.value || undefined,
        eventType: outboxEvent.value || undefined,
        search: outboxSearch.value.trim() || undefined,
      },
      responseType: 'text',
    })
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `notification-deliveries-${Date.now()}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
    toast.add({ title: t('CSV exported'), color: 'success' })
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error?.data?.message || t('Could not export CSV'), color: 'error' })
  }
}
async function loadChannels(): Promise<void> {
  try {
    const res = await $fetch<any>('/api/v1/notifications')
    channels.value = Array.isArray(res?.data) ? res.data : []
  } catch { channels.value = [] }
}
async function testAllChannels(): Promise<void> {
  const active = channels.value.filter(row => row.active !== false).slice(0, 10)
  if (!active.length || testingAll.value) return
  testingAll.value = true
  testResults.value = []
  for (const channel of active) {
    try {
      const result = await $fetch<any>('/api/v1/notifications/test', {
        method: 'POST', body: { id: channel.id, eventStatus: 'up' },
      })
      testResults.value.push({ name: channel.name, ok: result?.ok !== false, message: result?.message || t('OK') })
    } catch (error: any) {
      testResults.value.push({ name: channel.name, ok: false, message: error?.data?.message || error?.message || t('Failed') })
    }
  }
  testingAll.value = false
  toast.add({ title: t('Channel tests finished'), color: testResults.value.every(row => row.ok) ? 'success' : 'warning' })
}
async function retryDelivery(id: string): Promise<void> {
  if (retryingDelivery.value) return
  retryingDelivery.value = id
  try {
    await $fetch(`/api/v1/notifications/${id}/retry`, { method: 'POST' })
    toast.add({ title: t('Retry queued'), color: 'success' })
    await fetchOutbox()
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error?.data?.message || t('Could not retry'), color: 'error' })
  } finally {
    retryingDelivery.value = ''
  }
}
const outboxCursor = ref<string | null>(null)
const outboxWorkspace = ref('')
const outboxHasMore = ref(false)
const outboxLoading = ref(false)
const outboxError = ref('')
const logSearch = ref(''), logOrder = ref<'desc' | 'asc'>('desc')
const outboxCounts = computed(() => {
  const counts: Record<string, number> = {}
  for (const row of outbox.value) counts[row.status] = (counts[row.status] || 0) + 1
  return counts
})
async function copyLogSummary() {
  const header = ['Time', 'Workspace', 'Monitor', 'Channel', 'Event', 'Status', 'Attempts', 'Error']
  const lines = visibleOutbox.value.map(row => [
    row.createdAt.slice(0, 19).replace('T', ' '), row.workspace, row.monitor, row.channel,
    row.eventType, row.status, row.attempts, row.error,
  ].map(value => String(value ?? '')).join('\t'))
  try {
    await navigator.clipboard.writeText([header.join('\t'), ...lines].join('\n'))
    toast.add({title:t('Copied'), description:t('Delivery log summary copied'), color:'success'})
  } catch {
    toast.add({title:t('Error'), description:t('Clipboard unavailable'), color:'error'})
  }
}

const visibleOutbox = computed(() => {
  const query = logSearch.value.trim().toLowerCase()
  const rows = query
    ? outbox.value.filter(row => [row.monitor, row.channel, row.workspace, row.eventType, row.error].some(value => String(value || '').toLowerCase().includes(query)))
    : outbox.value
  return logOrder.value === 'asc' ? [...rows].reverse() : rows
})

async function fetchOutbox(reset = true) {
  outboxLoading.value = true
  outboxError.value = ''
  try {
    const result = await $fetch<any>('/api/v1/notifications/outbox', {
      query: {
        status: outboxStatus.value || undefined,
        eventType: outboxEvent.value || undefined,
        search: outboxSearch.value.trim() || undefined,
        workspaceId: outboxWorkspace.value || undefined,
        cursor: reset ? undefined : outboxCursor.value || undefined,
        limit: 25,
      },
    })
    outbox.value = reset ? (result?.data || []) : [...outbox.value, ...(result?.data || [])]
    outboxSummary.value = result?.summary || {}
    outboxCursor.value = result?.page?.nextCursor || null
    outboxHasMore.value = !!result?.page?.hasMore
  } catch (e: any) {
    outboxError.value = e?.data?.message || t('Unable to load delivery log')
  } finally {
    outboxLoading.value = false
  }
}
watch([outboxStatus, outboxWorkspace], () => { void fetchOutbox() })

</script>
<template>
<div class="space-y-8"><SettingsResourceSettings kind="notification" :title="$t('Notifications')" />
<section v-if="platformAdmin" class="section-card space-y-4">
  <div>
    <h3 class="font-semibold text-lg">{{ $t('Alert delay') }}</h3>
    <p class="text-sm text-secondary mt-1">{{ $t('Wait before notifying on a DOWN state. If the monitor recovers within the delay, no alert is sent. Set 0 for immediate alerts.') }}</p>
  </div>
  <div class="flex flex-wrap items-end gap-3">
    <label class="block">{{ $t('Delay (minutes)') }}
      <input v-model.number="alertDelay" type="number" min="0" max="1440" class="input-field mt-1 max-w-40" />
    </label>
    <button class="btn btn-primary" @click="saveAlertDelay">{{ $t('Save alert delay') }}</button>
  </div>
</section>

<section v-if="platformAdmin" class="section-card space-y-5">
  <div>
    <h3 class="font-semibold text-lg">{{ $t('TLS certificate expiry notifications') }}</h3>
    <p class="text-sm text-secondary mt-1">{{ $t('Global notification days before expiry') }}</p>
    <p class="text-sm text-secondary mt-1" data-testid="tls-expiry-shared-note">{{ $t('The same days rate expiring certificates in security scans (first: critical, second: high, last: medium) and set the expiring-soon window on the certificate overview.') }}</p>
  </div>
  <div class="flex flex-wrap items-center gap-2">
    <button v-for="day in tlsExpiryDays" :key="day" class="btn btn-secondary" @click="removeTlsExpiryDay(day)">{{ $t('{day} days ×', { day }) }}</button>
    <span v-if="!tlsExpiryDays.length" class="text-sm text-secondary">{{ $t('No thresholds configured.') }}</span>
  </div>
  <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 items-end">
    <label class="block">{{ $t('Days') }}
      <input v-model.number="newTlsExpiryDay" type="number" min="1" max="365" class="input-field mt-1 max-w-xs" :placeholder="$t('e.g. 30')" />
    </label>
    <div class="flex flex-wrap gap-2">
      <button class="btn btn-secondary" @click="addTlsExpiryDay">{{ $t('Add day') }}</button>
      <button class="btn btn-primary" @click="saveTlsExpirySettings">{{ $t('Save TLS settings') }}</button>
    </div>
  </div>
</section>

<section class="section-card space-y-3">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h3 class="font-semibold">{{ $t('Channel health') }}</h3>
      <p class="text-sm text-secondary">{{ $t('{channels} channels · {active} active · {failed} failed test(s)', { channels: channels.length, active: channels.filter(row => row.active !== false).length, failed: testResults.filter(row => !row.ok).length }) }}</p>
    </div>
    <button class="btn btn-secondary" :disabled="testingAll || !channels.some(row => row.active !== false)" @click="testAllChannels">
      {{ testingAll ? $t('mcpTesting') : $t('Test all active channels') }}
    </button>
  </div>
  <div v-if="channelHealth.length" class="mt-3 overflow-x-auto">
    <table class="table">
      <thead><tr><th>{{ $t('Channel') }}</th><th>{{ $t('Type') }}</th><th>{{ $t('Last delivery') }}</th><th>{{ $t('Delivered 24h') }}</th><th>{{ $t('Failed 24h') }}</th><th>{{ $t('Actions') }}</th></tr></thead>
      <tbody>
        <tr v-for="row in channelHealth" :key="row.id">
          <td>{{ row.name }}</td>
          <td class="text-secondary text-sm">{{ row.type }}</td>
          <td class="text-sm">
            <span :class="row.last?.status === 'dead' ? 'text-red-400' : row.last?.status === 'delivered' ? 'text-emerald-400' : 'text-secondary'">
              {{ row.last?.status || $t('no attempts') }}
            </span>
            <span v-if="row.last?.error" class="text-tertiary ml-1">· {{ row.last.error }}</span>
          </td>
          <td class="text-secondary">{{ row.delivered24h }}</td>
          <td class="text-secondary">{{ row.failed24h }}</td>
          <td><button class="btn btn-secondary text-xs" @click="toggleChannel(row)">{{ row.active === false ? $t('Enable') : $t('Mute') }}</button></td>
        </tr>
      </tbody>
    </table>
  </div>
  <div v-if="testResults.length" class="mt-3 space-y-1">
    <div v-for="row in testResults" :key="row.name" class="flex flex-wrap gap-2 text-sm">
      <span class="font-medium">{{ row.name }}</span>
      <span :class="row.ok ? 'text-emerald-400' : 'text-red-400'">{{ row.ok ? $t('OK') : $t('FAIL') }}</span>
      <span class="text-secondary">{{ row.message }}</span>
    </div>
  </div>
</section>

<section v-if="platformAdmin" class="section-card space-y-3">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h3 class="font-semibold">{{ $t('settingsDeliveryLog') }}</h3>
      <p class="text-sm text-secondary">{{ $t('settingsDeliveryLogHint') }}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <input v-model="outboxSearch" type="search" maxlength="120" :placeholder="$t('Search monitor, channel or error')" :aria-label="$t('Search delivery log')" class="input-field max-w-xs" @keyup.enter="fetchOutbox()" />
      <CommonAppNativeSelect v-model="outboxEvent" class="select-field" :aria-label="$t('Filter delivery event')" @change="fetchOutbox()">
        <option value="">{{ $t('All events') }}</option><option value="status">{{ $t('Status') }}</option><option value="tls-expiry">{{ $t('TLS expiry') }}</option><option value="response-time">{{ $t('Response time') }}</option><option value="resend">{{ $t('Still down') }}</option><option value="latency-anomaly">{{ $t('Slower than usual') }}</option><option value="flow-fallback">{{ $t('Fallback selector used') }}</option>
      </CommonAppNativeSelect>
      <CommonAppNativeSelect v-model="outboxStatus" class="select-field" :aria-label="$t('Filter delivery status')">
        <option value="">{{ $t('All statuses') }}</option><option value="pending">{{ $t('Pending') }}</option><option value="processing">{{ $t('Processing') }}</option><option value="delivered">{{ $t('Delivered') }}</option><option value="cancelled">{{ $t('Cancelled') }}</option><option value="dead">{{ $t('Failed') }}</option>
      </CommonAppNativeSelect>
      <CommonAppNativeSelect v-model="logOrder" class="select-field" :aria-label="$t('Delivery log order')"><option value="desc">{{ $t('Newest first') }}</option><option value="asc">{{ $t('Oldest first') }}</option></CommonAppNativeSelect>
      <input v-model="outboxWorkspace" type="number" min="1" class="input-field max-w-32" :aria-label="$t('Workspace ID filter')" :placeholder="$t('Workspace ID')">
      <button class="btn btn-secondary" :disabled="outboxLoading" @click="fetchOutbox()">{{ $t('Refresh') }}</button>
      <button class="btn btn-secondary" @click="exportOutbox">{{ $t('Export CSV') }}</button>
      <button v-if="(outboxSummary.dead || 0) > 0" class="btn btn-secondary" :disabled="retryingAll || outboxLoading" @click="retryAllDead">
        {{ retryingAll ? $t('Queuing…') : $t('Retry failed ({count})', { count: Math.min(outboxSummary.dead || 0, 100) }) }}
      </button>
      <button class="btn btn-secondary" :aria-label="$t('Copy delivery log summary')" :disabled="!visibleOutbox.length" @click="copyLogSummary">{{ $t('Copy summary') }}</button>
    </div>
  </div>
  <div v-if="Object.keys(outboxSummary).length" class="flex flex-wrap gap-2 my-3 text-sm" :aria-label="$t('Delivery summary')">
    <span class="badge badge-success">{{ $t('Delivered {count}', { count: outboxSummary.delivered || 0 }) }}</span>
    <span class="badge badge-danger">{{ $t('Failed {count}', { count: outboxSummary.dead || 0 }) }}</span>
    <span class="badge badge-warning">{{ $t('Pending {count}', { count: (outboxSummary.pending || 0) + (outboxSummary.processing || 0) }) }}</span>
    <span class="badge">{{ $t('Cancelled {count}', { count: outboxSummary.cancelled || 0 }) }}</span>
  </div>
  <p v-if="outboxError" role="alert" class="text-sm text-red-400">{{ outboxError }}</p>
  <div class="overflow-x-auto">
    <table class="table">
      <thead><tr><th>{{ $t('Time') }}</th><th>{{ $t('Workspace') }}</th><th>{{ $t('Monitor') }}</th><th>{{ $t('Channel') }}</th><th>{{ $t('Event') }}</th><th>{{ $t('Status') }}</th><th>{{ $t('Attempts') }}</th><th>{{ $t('Error') }}</th><th>{{ $t('Actions') }}</th></tr></thead>
      <tbody>
        <tr v-for="row in visibleOutbox" :key="row.id">
          <td class="text-secondary">{{ row.createdAt.slice(0, 19).replace('T', ' ') }}</td>
          <td class="text-secondary">{{ row.workspace || '—' }}</td>
          <td>{{ row.monitor || '—' }}</td>
          <td>{{ row.channel || '—' }}</td>
          <td class="text-secondary">{{ row.eventType }}</td>
          <td><span :class="row.status === 'dead' ? 'text-red-400' : row.status === 'delivered' ? 'text-emerald-400' : 'text-secondary'">{{ row.status }}</span></td>
          <td class="text-secondary">{{ row.attempts }}</td>
          <td class="text-secondary max-w-xs">
            <template v-if="row.error">
              <span :title="deliveryErrorInfo(row.error)?.hint || ''">{{ deliveryErrorInfo(row.error)?.label || row.error }}</span>
              <span class="block text-xs text-tertiary">{{ deliveryErrorInfo(row.error)?.hint || '' }}</span>
            </template>
            <template v-else>—</template>
          </td>
          <td>
            <button v-if="row.status === 'dead'" class="btn btn-secondary text-xs" :disabled="!!retryingDelivery" @click="retryDelivery(row.id)">
              {{ retryingDelivery === row.id ? $t('Queuing…') : $t('Retry') }}
            </button>
          </td>
        </tr>
        <tr v-if="!visibleOutbox.length && !outboxLoading">
          <td colspan="9" class="text-center text-secondary py-6">
            <p>{{ outboxSearch || outboxStatus || outboxEvent || outboxWorkspace || logOrder ? $t('No attempts match these filters.') : $t('No delivery attempts yet.') }}</p>
            <p class="text-xs mt-1">{{ outboxSearch || outboxStatus || outboxEvent || outboxWorkspace ? $t('Try clearing a filter.') : $t('Use Test on a channel above, or wait for a monitor status change.') }}</p>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <button v-if="outboxHasMore" class="btn btn-secondary" :disabled="outboxLoading" @click="fetchOutbox(false)">{{ $t('Load more') }}</button>
  <div class="flex flex-wrap items-center gap-2 mt-4 border-t border-default pt-4">
    <label class="text-sm text-toned">{{ $t('Cleanup finished deliveries older than') }}
      <input v-model.number="cleanupDays" type="number" min="30" max="365" class="input-field w-24 ml-1" />
      {{ $t('days') }}
    </label>
    <button class="btn btn-secondary text-xs" @click="previewCleanup">{{ $t('Preview') }}</button>
    <button v-if="cleanupPreview !== null" class="btn btn-secondary text-xs" :disabled="!cleanupPreview || cleaning" @click="cleanupOld">
      {{ cleaning ? $t('Deleting…') : $t('Delete {count} rows', { count: Math.min(cleanupPreview, 1000) }) }}
    </button>
    <span v-if="cleanupPreview !== null" class="text-xs text-secondary">{{ $t('{count} matched (max 1000 per run)', { count: cleanupPreview }) }}</span>
  </div>
</section>

</div>
</template>
