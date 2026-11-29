<script setup lang="ts">
definePageMeta({middleware:['auth']})
const toast=useToast()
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
    toast.add({ title: 'Success', description: 'Alert delay saved', color: 'success' })
  } catch (error: any) {
    toast.add({ title: 'Error', description: error.data?.message || 'Failed to save alert delay', color: 'error' })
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
    toast.add({ title: 'Success', description: 'TLS expiry settings saved', color: 'success' })
  } catch (error: any) {
    toast.add({ title: 'Error', description: error.data?.message || 'Failed to save settings', color: 'error' })
  }
}
onMounted(async()=>{
  await fetchTlsExpirySettings()
  await fetchAlertDelay()
  platformAdmin.value=!!(await $fetch<{data?:{platformAdmin?:boolean}}>('/api/auth/session')).data?.platformAdmin
  if (platformAdmin.value) await fetchOutbox()
})
// Delivery log (platform admin only)
const alertDelay = ref(0)
const outbox = ref<any[]>([])
const outboxStatus = ref('')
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
    toast.add({title:'Copied', description:'Delivery log summary copied', color:'success'})
  } catch {
    toast.add({title:'Error', description:'Clipboard unavailable', color:'error'})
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
      query: { status: outboxStatus.value || undefined, workspaceId: outboxWorkspace.value || undefined, cursor: reset ? undefined : outboxCursor.value || undefined, limit: 25 },
    })
    outbox.value = reset ? (result?.data || []) : [...outbox.value, ...(result?.data || [])]
    outboxCursor.value = result?.page?.nextCursor || null
    outboxHasMore.value = !!result?.page?.hasMore
  } catch (e: any) {
    outboxError.value = e?.data?.message || 'Unable to load delivery log'
  } finally {
    outboxLoading.value = false
  }
}
watch([outboxStatus, outboxWorkspace], () => { void fetchOutbox() })

</script>
<template>
<div class="space-y-8"><SettingsResourceSettings kind="notification" title="Notifications" />
<section v-if="platformAdmin" class="section-card space-y-4">
  <div>
    <h3 class="font-semibold text-lg">Alert delay</h3>
    <p class="text-sm text-secondary mt-1">Wait before notifying on a DOWN state. If the monitor recovers within the delay, no alert is sent. Set 0 for immediate alerts.</p>
  </div>
  <div class="flex flex-wrap items-end gap-3">
    <label class="block">Delay (minutes)
      <input v-model.number="alertDelay" type="number" min="0" max="1440" class="input-field mt-1 max-w-40" />
    </label>
    <button class="btn btn-primary" @click="saveAlertDelay">Save alert delay</button>
  </div>
</section>

<section v-if="platformAdmin" class="section-card space-y-5">
  <div>
    <h3 class="font-semibold text-lg">TLS certificate expiry notifications</h3>
    <p class="text-sm text-secondary mt-1">Global notification days before expiry</p>
  </div>
  <div class="flex flex-wrap items-center gap-2">
    <button v-for="day in tlsExpiryDays" :key="day" class="btn btn-secondary" @click="removeTlsExpiryDay(day)">{{day}} days ×</button>
    <span v-if="!tlsExpiryDays.length" class="text-sm text-secondary">No thresholds configured.</span>
  </div>
  <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 items-end">
    <label class="block">Days
      <input v-model.number="newTlsExpiryDay" type="number" min="1" max="365" class="input-field mt-1 max-w-xs" placeholder="e.g. 30" />
    </label>
    <div class="flex flex-wrap gap-2">
      <button class="btn btn-secondary" @click="addTlsExpiryDay">Add day</button>
      <button class="btn btn-primary" @click="saveTlsExpirySettings">Save TLS settings</button>
    </div>
  </div>
</section>

<section v-if="platformAdmin" class="section-card space-y-3">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h3 class="font-semibold">{{ 'Delivery log' }}</h3>
      <p class="text-sm text-secondary">{{ 'Recent notification attempts. Payloads and integration URLs are never shown.' }}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <CommonAppNativeSelect v-model="outboxStatus" class="select-field" aria-label="Filter delivery status">
        <option value="">All statuses</option><option value="pending">Pending</option><option value="processing">Processing</option><option value="delivered">Delivered</option><option value="cancelled">Cancelled</option><option value="dead">Failed</option>
      </CommonAppNativeSelect>
      <CommonAppNativeSelect v-model="logOrder" class="select-field" aria-label="Delivery log order"><option value="desc">Newest first</option><option value="asc">Oldest first</option></CommonAppNativeSelect>
      <input v-model="outboxWorkspace" type="number" min="1" class="input-field max-w-32" aria-label="Workspace ID filter" placeholder="Workspace ID">
      <input v-model="logSearch" type="search" class="input-field max-w-xs" aria-label="Search delivery log" placeholder="Search monitor, channel, event or error">
      <button class="btn btn-secondary" :disabled="outboxLoading" @click="fetchOutbox()">Refresh</button>
      <button class="btn btn-secondary" aria-label="Copy delivery log summary" :disabled="!visibleOutbox.length" @click="copyLogSummary">Copy summary</button>
    </div>
  </div>
  <div class="flex flex-wrap gap-2 text-xs" aria-label="Delivery summary">
    <span v-for="status in ['delivered','dead','pending','processing','cancelled']" :key="status" class="rounded-full border border-current/15 px-2 py-0.5" :class="status === 'dead' ? 'text-red-400' : status === 'delivered' ? 'text-emerald-400' : 'text-secondary'">
      {{ status }}: {{ outboxCounts[status] || 0 }}
    </span>
    <span class="text-secondary">Loaded: {{ outbox.length }}</span>
  </div>
  <p v-if="outboxError" role="alert" class="text-sm text-red-400">{{ outboxError }}</p>
  <div class="overflow-x-auto">
    <table class="table">
      <thead><tr><th>Time</th><th>Workspace</th><th>Monitor</th><th>Channel</th><th>Event</th><th>Status</th><th>Attempts</th><th>Error</th></tr></thead>
      <tbody>
        <tr v-for="row in visibleOutbox" :key="row.id">
          <td class="text-secondary">{{ row.createdAt.slice(0, 19).replace('T', ' ') }}</td>
          <td class="text-secondary">{{ row.workspace || '—' }}</td>
          <td>{{ row.monitor || '—' }}</td>
          <td>{{ row.channel || '—' }}</td>
          <td class="text-secondary">{{ row.eventType }}</td>
          <td><span :class="row.status === 'dead' ? 'text-red-400' : row.status === 'delivered' ? 'text-emerald-400' : 'text-secondary'">{{ row.status }}</span></td>
          <td class="text-secondary">{{ row.attempts }}</td>
          <td class="text-secondary max-w-xs truncate" :title="row.error || ''">{{ row.error || '—' }}</td>
        </tr>
        <tr v-if="!visibleOutbox.length && !outboxLoading"><td colspan="8" class="text-center text-secondary py-4">{{ logSearch.trim() ? 'No delivery attempts match this search.' : 'No delivery attempts found.' }}</td></tr>
      </tbody>
    </table>
  </div>
  <button v-if="outboxHasMore" class="btn btn-secondary" :disabled="outboxLoading" @click="fetchOutbox(false)">Load more</button>
</section>

</div>
</template>
