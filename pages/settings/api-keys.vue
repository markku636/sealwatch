<script setup lang="ts">
const toast = useToast()
const { t } = (useI18n as any)()
const { canManage, current, environment, load } = useWorkspace()
const newKeyScope = ref<'read' | 'write'>('read')
const pinEnvironment = ref(true)
const newKeyExpiry = ref('')
const apiKeys = ref<any[]>([])
const loading = ref(true)
const showForm = ref(false)
const newKeyName = ref('')
const newKeyValue = ref('')

onMounted(async () => { await load(); if (canManage.value) await fetchKeys(); else loading.value = false })

async function fetchKeys() {
  loading.value = true
  try {
    const response = await $fetch('/api/v1/api-keys') as any
    // Handle both { ok, data } format and direct array format
    apiKeys.value = response?.data || response || []
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to load'), color: 'error' })
  } finally {
    loading.value = false
  }
}

async function generateKey() {
  if (!newKeyName.value) {
    toast.add({ title: t('Error'), description: t('Please enter a name'), color: 'error' })
    return
  }
  try {
    const result = await $fetch('/api/v1/api-keys', { method: 'POST', body: { name: newKeyName.value, scope: newKeyScope.value, ...(pinEnvironment.value ? { environmentId: environment.value?.id } : {}), ...(newKeyExpiry.value ? { expires: new Date(newKeyExpiry.value).toISOString() } : {}) } }) as any
    newKeyValue.value = result.key
    toast.add({ title: t('Success'), description: t('API key generated'), color: 'success' })
    await fetchKeys()
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to generate'), color: 'error' })
  }
}

async function toggleKey(key: any) {
  try {
    await $fetch(`/api/v1/api-keys/${key.id}`, { method: 'PUT', body: { active: !key.active } })
    toast.add({ title: t('Success'), description: key.active ? t('API key disabled') : t('API key enabled'), color: 'success' })
    await fetchKeys()
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to update key'), color: 'error' })
  }
}

async function deleteKey(id: number) {
  if (!confirm(t('Delete this API key?'))) return
  try {
    await $fetch(`/api/v1/api-keys/${id}`, { method: 'DELETE' })
    toast.add({ title: t('Success'), description: t('API key deleted'), color: 'success' })
    await fetchKeys()
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to delete'), color: 'error' })
  }
}

function copyToClipboard(text: string) {
  navigator.clipboard.writeText(text)
  toast.add({ title: t('Copied'), description: t('Copied to clipboard'), color: 'success' })
}
</script>

<template>
  <div>
    <div class="flex justify-between items-center mb-6">
      <h4 class="text-lg font-semibold text-gray-900 dark:text-white">{{ $t('API Keys') }}</h4>
      <button v-if="canManage" class="btn btn-primary" @click="showForm = true">{{ $t('Generate Key') }}</button>
    </div>

    <div class="alert alert-info mb-6">
      {{ $t('API keys allow external applications to access the SealWatch API. Keep your keys secure.') }}
    </div>

    <p v-if="!canManage" class="text-muted mb-4">{{ $t('Workspace owners manage API keys.') }}</p>
    <div v-if="loading" class="text-center py-8 text-gray-600 dark:text-gray-400">{{ $t('Loading...') }}</div>

    <div v-else-if="apiKeys.length === 0" class="section-card text-center py-8">
      <p class="text-gray-600 dark:text-gray-400 mb-4">{{ $t('No API keys generated yet.') }}</p>
      <button v-if="canManage" class="btn btn-primary" @click="showForm = true">{{ $t('Generate Your First Key') }}</button>
    </div>

    <div v-else class="section-card">
      <div class="space-y-3">
        <div v-for="key in apiKeys" :key="key.id" class="flex justify-between items-center p-4 bg-gray-100 dark:bg-gray-700 rounded-lg">
          <div>
            <span class="font-medium text-gray-900 dark:text-white">{{ key.name }}</span>
            <span class="text-xs ml-2 px-2 py-0.5 rounded" :class="key.active ? 'bg-emerald-500/20 text-emerald-500' : 'bg-gray-500/20 text-gray-400'">
              {{ key.active ? $t('Active') : $t('Disabled') }}
            </span>
            <span class="text-sm ml-2">{{ key.scope }} · {{ key.environmentId ? current?.environments.find(e => e.id === key.environmentId)?.name : $t('mcpAllEnvironments') }}</span>
            <span class="text-sm text-gray-600 dark:text-gray-400 ml-2">{{ $t('Created: {date}', { date: new Date(key.createdAt).toLocaleDateString() }) }}</span>
          </div>
          <div v-if="canManage" class="flex gap-2">
            <button class="btn btn-secondary" @click="toggleKey(key)">{{ key.active ? $t('Disable') : $t('Enable') }}</button>
            <button class="btn btn-danger" @click="deleteKey(key.id)">{{ $t('Delete') }}</button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showForm" class="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div class="bg-white dark:bg-gray-800 rounded-xl p-6 max-w-md w-full mx-4">
        <h3 class="text-xl font-bold text-gray-900 dark:text-white mb-4">{{ $t('Generate API Key') }}</h3>
        <div v-if="newKeyValue">
          <div class="alert alert-warning mb-4">{{ $t('This key will only be shown once!') }}</div>
          <div class="flex gap-2 mb-4">
            <input :value="newKeyValue" type="text" class="input-field flex-1 font-mono text-sm" readonly />
            <button class="btn btn-secondary" @click="copyToClipboard(newKeyValue)">{{ $t('Copy') }}</button>
          </div>
          <button class="btn btn-primary w-full" @click="showForm = false; newKeyValue = ''; newKeyName = ''">{{ $t('Done') }}</button>
        </div>
        <form v-else @submit.prevent="generateKey" class="space-y-4">
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{{ $t('Key Name') }}</label>
            <input v-model="newKeyName" type="text" class="input-field" :placeholder="$t('e.g., CI/CD Pipeline')" />
          </div>
          <label class="block">{{ $t('Permission') }}<CommonAppNativeSelect v-model="newKeyScope" class="input-field mt-2" :aria-label="$t('API key permission')"><option value="read">{{ $t('Read only') }}</option><option value="write">{{ $t('Read and write monitors') }}</option></CommonAppNativeSelect></label>
          <label class="flex items-center gap-2"><input v-model="pinEnvironment" type="checkbox">{{ $t('Limit to {name}', { name: environment?.name || $t('current environment') }) }}</label>
          <label class="block">{{ $t('Expiration (optional)') }}<input v-model="newKeyExpiry" type="datetime-local" class="input-field mt-2"></label>
          <div class="flex gap-3 pt-4">
            <button type="button" class="btn btn-secondary flex-1" @click="showForm = false">{{ $t('Cancel') }}</button>
            <button type="submit" class="btn btn-primary flex-1">{{ $t('Generate') }}</button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
