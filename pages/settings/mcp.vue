<script setup lang="ts">
// script 內的翻譯：用 $t 的包裝，避免 useI18n() 深型別造成 vue-tsc 爆炸。
// 舊寫法 useNuxtApp().$t 執行時不存在；改用 useI18n
const { t } = (useI18n as any)()
const toast = useToast()
const { canManage, current, load } = useWorkspace()
const origin = ref('')
const tools = ref<Array<{ name: string; description: string }>>([])
const toolError = ref('')
const testing = ref(false)
const testResult = ref('')
const apiKeys = ref<Array<{ id: number; name: string; scope: 'read' | 'write'; active: boolean; environmentId: number | null }>>([])
const keysLoading = ref(true)

const endpoint = computed(() => `${origin.value || 'https://uptime.markkulab.net'}/api/v1/mcp`)
const clientConfig = computed(() => JSON.stringify({
  mcpServers: {
    sealwatch: { type: 'http', url: endpoint.value, headers: { 'x-api-key': '${SEALWATCH_API_KEY}' } },
  },
}, null, 2))

async function rpc(method: string, params?: Record<string, unknown>) {
  const response = await fetch('/api/v1/mcp', {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, ...(params ? { params } : {}) }),
  })
  const body = await response.json()
  if (!response.ok || body.error) throw new Error(body.error?.message || `HTTP ${response.status}`)
  return body.result
}

async function fetchKeys() {
  keysLoading.value = true
  try {
    const response = await $fetch('/api/v1/api-keys') as any
    apiKeys.value = response?.data || response || []
  } catch (error: any) {
    toast.add({ title: t('mcpError'), description: error.data?.message || t('mcpLoadKeysFailed'), color: 'error' })
  } finally {
    keysLoading.value = false
  }
}

async function setScope(key: { id: number; name: string; scope: 'read' | 'write' }, scope: 'read' | 'write') {
  if (key.scope === scope) return
  try {
    await $fetch(`/api/v1/api-keys/${key.id}`, { method: 'PUT', body: { scope } })
    key.scope = scope
    toast.add({ title: t('mcpPermUpdated'), description: `${key.name} → ${scope}`, color: 'success' })
  } catch (error: any) {
    toast.add({ title: t('mcpError'), description: error.data?.message || t('mcpUpdatePermFailed'), color: 'error' })
  }
}

onMounted(async () => {
  origin.value = window.location.origin
  try {
    tools.value = (await rpc('tools/list')).tools
  } catch (error: any) {
    toolError.value = error.message || t('mcpLoadToolsFailed')
  }
  await load()
  if (canManage.value) await fetchKeys()
  else keysLoading.value = false
})

async function testConnection() {
  testing.value = true
  testResult.value = ''
  try {
    await rpc('initialize', { protocolVersion: '2025-06-18' })
    const result = await rpc('tools/call', { name: 'monitor_overview', arguments: {} })
    if (result.isError) throw new Error(result.content?.[0]?.text || 'Tool error')
    const data = JSON.parse(result.content[0].text)
    testResult.value = `Connected · ${tools.value.length || 16} tools · ${data.data.total} monitors in scope`
    toast.add({ title: t('mcpConnOk'), description: testResult.value, color: 'success' })
  } catch (error: any) {
    testResult.value = `Failed: ${error.message || 'unknown error'}`
    toast.add({ title: t('mcpConnFailed'), description: testResult.value, color: 'error' })
  } finally {
    testing.value = false
  }
}

async function copy(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: t('mcpCopied'), description: label, color: 'success' })
  } catch {
    toast.add({ title: t('mcpCopyFailed'), description: t('mcpCopyFailed'), color: 'error' })
  }
}
</script>

<template>
  <div class="space-y-6">
    <div class="alert alert-info">
      {{ $t('mcpIntro') }}
    </div>

    <div class="section-card">
      <div class="flex justify-between items-center mb-3">
        <h4 class="text-lg font-semibold text-gray-900 dark:text-white">{{ $t('mcpEndpoint') }}</h4>
        <button class="btn btn-secondary" @click="copy(endpoint, $t('mcpCopied'))">{{ $t('mcpCopy') }}</button>
      </div>
      <code class="block p-3 rounded-lg bg-gray-100 dark:bg-gray-800 text-sm break-all">{{ endpoint }}</code>
      <p class="text-sm text-gray-600 dark:text-gray-400 mt-2">
        {{ $t('mcpEndpointHint') }}
      </p>
    </div>

    <div class="section-card">
      <div class="flex justify-between items-center mb-3">
        <h4 class="text-lg font-semibold text-gray-900 dark:text-white">{{ $t('mcpClientConfig') }}</h4>
        <button class="btn btn-secondary" @click="copy(clientConfig, $t('mcpCopy'))">{{ $t('mcpCopy') }}</button>
      </div>
      <p class="text-sm text-gray-600 dark:text-gray-400 mb-3">
        {{ $t('mcpClientHint') }}
      </p>
      <pre class="p-3 rounded-lg bg-gray-100 dark:bg-gray-800 text-xs overflow-x-auto">{{ clientConfig }}</pre>
    </div>

    <div class="section-card">
      <div class="flex justify-between items-center mb-3">
        <h4 class="text-lg font-semibold text-gray-900 dark:text-white">{{ $t('mcpKeyScope') }}</h4>
        <NuxtLink v-if="canManage" to="/settings/api-keys" class="btn btn-secondary">{{ $t('mcpManageKeys') }}</NuxtLink>
      </div>
      <p class="text-sm text-gray-600 dark:text-gray-400 mb-3">
        {{ $t('mcpKeyHint') }}
      </p>
      <p v-if="!canManage" class="text-sm text-gray-600 dark:text-gray-400">{{ $t('mcpOwnerOnly') }}</p>
      <p v-else-if="keysLoading" class="text-sm text-gray-600 dark:text-gray-400">{{ $t('mcpLoadKeysFailed') }}</p>
      <p v-else-if="!apiKeys.length" class="text-sm text-gray-600 dark:text-gray-400">{{ $t('mcpNoKeys') }}</p>
      <div v-else class="space-y-2">
        <div v-for="key in apiKeys" :key="key.id" class="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-gray-100 dark:bg-gray-800">
          <div class="min-w-0">
            <span class="font-medium text-gray-900 dark:text-white">{{ key.name }}</span>
            <span class="text-xs ml-2 px-2 py-0.5 rounded" :class="key.active ? 'bg-emerald-500/20 text-emerald-500' : 'bg-gray-500/20 text-gray-400'">
              {{ key.active ? $t('mcpActive') : $t('mcpDisabled') }}
            </span>
            <span class="text-xs text-gray-600 dark:text-gray-400 ml-2">
              {{ key.environmentId ? current?.environments.find(e => e.id === key.environmentId)?.name || $t('env {id}', { id: key.environmentId }) : $t('mcpAllEnvironments') }}
            </span>
          </div>
          <label class="flex items-center gap-2 text-sm">
            {{ $t('mcpScope') }}
            <CommonAppNativeSelect
              class="input-field w-28"
              :aria-label="$t('API key permission')"
              :model-value="key.scope"
              @update:model-value="setScope(key, $event as 'read' | 'write')"
            >
              <option value="read">{{ $t('read') }}</option>
              <option value="write">{{ $t('write') }}</option>
            </CommonAppNativeSelect>
          </label>
        </div>
      </div>
    </div>

    <div class="section-card">
      <div class="flex flex-wrap items-center gap-3 mb-3">
        <h4 class="text-lg font-semibold text-gray-900 dark:text-white">{{ $t('mcpTools') }}</h4>
        <button class="btn btn-primary" :disabled="testing" @click="testConnection">{{ testing ? $t('mcpTesting') : $t('mcpTest') }}</button>
      </div>
      <p v-if="testResult" class="text-sm mb-3" :class="testResult.startsWith('Connected') ? 'text-emerald-500' : 'text-red-500'">{{ testResult }}</p>
      <p v-if="toolError" class="text-sm text-red-500 mb-3">{{ toolError }}</p>
      <div v-else-if="tools.length" class="grid gap-2 md:grid-cols-2">
        <div v-for="tool in tools" :key="tool.name" class="p-3 rounded-lg bg-gray-100 dark:bg-gray-800">
          <code class="text-sm font-semibold text-primary">{{ tool.name }}</code>
          <p class="text-xs text-gray-600 dark:text-gray-400 mt-1">{{ tool.description }}</p>
        </div>
      </div>
      <p v-else class="text-sm text-gray-600 dark:text-gray-400">{{ $t('mcpLoadingTools') }}</p>
    </div>

    <div class="section-card">
      <h4 class="text-lg font-semibold text-gray-900 dark:text-white mb-2">{{ $t('mcpSecurity') }}</h4>
      <ul class="list-disc pl-5 text-sm text-gray-600 dark:text-gray-400 space-y-1">
        <li>{{ $t('mcpSec1') }}</li>
        <li>{{ $t('mcpSec2') }}</li>
        <li>{{ $t('mcpSec3') }}</li>
        <li>{{ $t('mcpSec4') }}</li>
        <li>{{ $t('mcpSec5') }}</li>
      </ul>
    </div>
  </div>
</template>
