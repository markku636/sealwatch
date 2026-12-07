<script setup lang="ts">
const toast = useToast()
const { t } = (useI18n as any)()
const loading = ref(true)
const clearing = ref(false)
const retentionDays = ref(180)

onMounted(async () => { loading.value = false })

async function clearHistory() {
  if (!confirm(t('This will delete all heartbeat data older than {days} days. Continue?', { days: retentionDays.value }))) return
  clearing.value = true
  try {
    await $fetch('/api/v1/monitor-history/clear', { method: 'POST', body: { days: retentionDays.value } })
    toast.add({ title: t('Success'), description: t('Bounded cleanup job queued'), color: 'success' })
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to clear'), color: 'error' })
  } finally {
    clearing.value = false
  }
}

async function clearAllHistory() {
  if (!confirm(t('This will delete ALL heartbeat data. This cannot be undone. Continue?'))) return
  clearing.value = true
  try {
    await $fetch('/api/v1/monitor-history/clear-all', { method: 'POST' })
    toast.add({ title: t('Success'), description: t('Full cleanup job queued'), color: 'success' })
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to clear'), color: 'error' })
  } finally {
    clearing.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <div class="section-card">
      <h5 class="text-lg font-semibold text-gray-900 dark:text-white mb-4">{{ $t('Monitor History') }}</h5>
      <p class="text-gray-600 dark:text-gray-400 mb-6">{{ $t('Manage your monitor heartbeat history data.') }}</p>

      <div class="mb-6">
        <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{{ $t('Clear history older than (days)') }}</label>
        <div class="flex gap-4">
          <input v-model.number="retentionDays" type="number" class="input-field w-32" min="1" />
          <button class="btn btn-primary" :disabled="clearing" @click="clearHistory">
            {{ clearing ? $t('Clearing...') : $t('Clear Old History') }}
          </button>
        </div>
      </div>

      <div class="pt-6 border-t border-gray-200 dark:border-gray-700">
        <h6 class="text-red-600 dark:text-red-400 font-medium mb-2">{{ $t('Danger Zone') }}</h6>
        <p class="text-gray-600 dark:text-gray-400 mb-4">{{ $t('Clear all heartbeat history data. This cannot be undone.') }}</p>
        <button class="btn btn-danger" :disabled="clearing" @click="clearAllHistory">
          {{ $t('Clear All History') }}
        </button>
      </div>
    </div>
  </div>
</template>
