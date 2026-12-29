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
    <!-- 頁面標題已由設定頁外框的內容標題顯示，這裡不再重複一次「API 金鑰」 -->
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-5">
      <p class="text-sm text-secondary">
        {{ $t('API keys allow external applications to access the SealWatch API. Keep your keys secure.') }}
      </p>
      <button v-if="canManage" class="btn btn-primary shrink-0 self-start sm:self-auto" @click="showForm = true">{{ $t('Generate Key') }}</button>
    </div>

    <p v-if="!canManage" class="text-muted mb-4">{{ $t('Workspace owners manage API keys.') }}</p>
    <div v-if="loading" class="text-center py-8 text-gray-600 dark:text-gray-400">{{ $t('Loading...') }}</div>

    <div v-else-if="apiKeys.length === 0" class="section-card text-center py-8">
      <p class="text-gray-600 dark:text-gray-400 mb-4">{{ $t('No API keys generated yet.') }}</p>
      <button v-if="canManage" class="btn btn-primary" @click="showForm = true">{{ $t('Generate Your First Key') }}</button>
    </div>

    <!-- 列表直接放在設定內容卡裡，不再外包一層 section-card（卡片套卡片、內距疊兩層） -->
    <ul v-else class="api-key-list">
      <li v-for="key in apiKeys" :key="key.id" class="api-key-row">
        <div class="min-w-0 flex-1 basis-64 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span class="font-medium text-primary truncate">{{ key.name }}</span>
          <span class="text-xs px-2 py-0.5 rounded" :class="key.active ? 'bg-emerald-500/20 text-emerald-500' : 'bg-gray-500/20 text-gray-400'">
            {{ key.active ? $t('Active') : $t('Disabled') }}
          </span>
          <span class="text-sm text-secondary">{{ key.scope }} · {{ key.environmentId ? current?.environments.find(e => e.id === key.environmentId)?.name : $t('mcpAllEnvironments') }}</span>
          <span class="text-sm text-secondary">{{ $t('Created: {date}', { date: new Date(key.createdAt).toLocaleDateString() }) }}</span>
        </div>
        <div v-if="canManage" class="flex shrink-0 gap-2">
          <button class="btn btn-secondary" @click="toggleKey(key)">{{ key.active ? $t('Disable') : $t('Enable') }}</button>
          <button class="btn btn-danger" @click="deleteKey(key.id)">{{ $t('Delete') }}</button>
        </div>
      </li>
    </ul>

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

<style scoped>
.api-key-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
/* 列用 bg-primary＋邊框：在設定內容卡（bg-secondary）上分得出來，暗色的「停用」按鈕（#334155）也不會跟列底色融在一起 */
.api-key-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1rem;
  padding: 0.875rem 1rem;
  border-radius: 0.5rem;
  border: 1px solid var(--border-color);
  background-color: var(--bg-primary);
}
</style>
