<script setup lang="ts">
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
    toast.add({ title: 'Error', description: error.data?.message || 'Failed to load API keys', color: 'error' })
  } finally {
    keysLoading.value = false
  }
}

async function setScope(key: { id: number; name: string; scope: 'read' | 'write' }, scope: 'read' | 'write') {
  if (key.scope === scope) return
  try {
    await $fetch(`/api/v1/api-keys/${key.id}`, { method: 'PUT', body: { scope } })
    key.scope = scope
    toast.add({ title: 'Permission updated', description: `${key.name} → ${scope}`, color: 'success' })
  } catch (error: any) {
    toast.add({ title: 'Error', description: error.data?.message || 'Failed to update permission', color: 'error' })
  }
}

onMounted(async () => {
  origin.value = window.location.origin
  try {
    tools.value = (await rpc('tools/list')).tools
  } catch (error: any) {
    toolError.value = error.message || 'Failed to load tools'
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
    toast.add({ title: 'MCP connection OK', description: testResult.value, color: 'success' })
  } catch (error: any) {
    testResult.value = `Failed: ${error.message || 'unknown error'}`
    toast.add({ title: 'MCP connection failed', description: testResult.value, color: 'error' })
  } finally {
    testing.value = false
  }
}

async function copy(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: 'Copied', description: label, color: 'success' })
  } catch {
    toast.add({ title: 'Copy failed', description: 'Select the text and copy manually.', color: 'error' })
  }
}
</script>

<template>
  <div class="space-y-6">
    <div class="alert alert-info">
      SealWatch 提供唯讀的 <strong>Streamable HTTP MCP</strong> endpoint，讓 AI 以既有 API key／角色搜尋監控項、
      心跳與可用率、事件與維護、通知投遞與狀態頁。所有工具都受限於目前 workspace/environment，沒有寫入工具。
    </div>

    <div class="section-card">
      <div class="flex justify-between items-center mb-3">
        <h4 class="text-lg font-semibold text-gray-900 dark:text-white">Endpoint</h4>
        <button class="btn btn-secondary" @click="copy(endpoint, 'Endpoint copied')">Copy</button>
      </div>
      <code class="block p-3 rounded-lg bg-gray-100 dark:bg-gray-800 text-sm break-all">{{ endpoint }}</code>
      <p class="text-sm text-gray-600 dark:text-gray-400 mt-2">
        POST JSON-RPC。未帶憑證回 401；GET 回 405（stateless server，只用 POST）。
      </p>
    </div>

    <div class="section-card">
      <div class="flex justify-between items-center mb-3">
        <h4 class="text-lg font-semibold text-gray-900 dark:text-white">AI client 設定</h4>
        <button class="btn btn-secondary" @click="copy(clientConfig, 'MCP config copied')">Copy</button>
      </div>
      <p class="text-sm text-gray-600 dark:text-gray-400 mb-3">
        在 OpenCode / Claude Code 的 MCP 設定加入以下內容；先到
        <NuxtLink to="/settings/api-keys" class="text-primary hover:underline">API Keys</NuxtLink>
        產生金鑰並設為環境變數 <code>SEALWATCH_API_KEY</code>。預設 <code>read</code> scope 已足夠。
      </p>
      <pre class="p-3 rounded-lg bg-gray-100 dark:bg-gray-800 text-xs overflow-x-auto">{{ clientConfig }}</pre>
    </div>

    <div class="section-card">
      <div class="flex justify-between items-center mb-3">
        <h4 class="text-lg font-semibold text-gray-900 dark:text-white">API key 權限</h4>
        <NuxtLink v-if="canManage" to="/settings/api-keys" class="btn btn-secondary">管理金鑰</NuxtLink>
      </div>
      <p class="text-sm text-gray-600 dark:text-gray-400 mb-3">
        MCP 工具全部唯讀，<code>read</code> scope 已足夠；<code>write</code> 只放寬 REST 寫入，不會讓 MCP 變成可寫。
        金鑰仍受限於其綁定的 workspace/environment。
      </p>
      <p v-if="!canManage" class="text-sm text-gray-600 dark:text-gray-400">只有 workspace owner 可以變更金鑰權限。</p>
      <p v-else-if="keysLoading" class="text-sm text-gray-600 dark:text-gray-400">Loading API keys…</p>
      <p v-else-if="!apiKeys.length" class="text-sm text-gray-600 dark:text-gray-400">尚無 API key，請先到 API Keys 頁產生。</p>
      <div v-else class="space-y-2">
        <div v-for="key in apiKeys" :key="key.id" class="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-gray-100 dark:bg-gray-800">
          <div class="min-w-0">
            <span class="font-medium text-gray-900 dark:text-white">{{ key.name }}</span>
            <span class="text-xs ml-2 px-2 py-0.5 rounded" :class="key.active ? 'bg-emerald-500/20 text-emerald-500' : 'bg-gray-500/20 text-gray-400'">
              {{ key.active ? 'Active' : 'Disabled' }}
            </span>
            <span class="text-xs text-gray-600 dark:text-gray-400 ml-2">
              {{ key.environmentId ? current?.environments.find(e => e.id === key.environmentId)?.name || `env ${key.environmentId}` : 'All environments' }}
            </span>
          </div>
          <label class="flex items-center gap-2 text-sm">
            Scope
            <CommonAppNativeSelect
              class="input-field w-28"
              aria-label="API key permission"
              :model-value="key.scope"
              @update:model-value="setScope(key, $event as 'read' | 'write')"
            >
              <option value="read">read</option>
              <option value="write">write</option>
            </CommonAppNativeSelect>
          </label>
        </div>
      </div>
    </div>

    <div class="section-card">
      <div class="flex flex-wrap items-center gap-3 mb-3">
        <h4 class="text-lg font-semibold text-gray-900 dark:text-white">Tools</h4>
        <button class="btn btn-primary" :disabled="testing" @click="testConnection">{{ testing ? 'Testing…' : 'Test connection' }}</button>
      </div>
      <p v-if="testResult" class="text-sm mb-3" :class="testResult.startsWith('Connected') ? 'text-emerald-500' : 'text-red-500'">{{ testResult }}</p>
      <p v-if="toolError" class="text-sm text-red-500 mb-3">{{ toolError }}</p>
      <div v-else-if="tools.length" class="grid gap-2 md:grid-cols-2">
        <div v-for="tool in tools" :key="tool.name" class="p-3 rounded-lg bg-gray-100 dark:bg-gray-800">
          <code class="text-sm font-semibold text-primary">{{ tool.name }}</code>
          <p class="text-xs text-gray-600 dark:text-gray-400 mt-1">{{ tool.description }}</p>
        </div>
      </div>
      <p v-else class="text-sm text-gray-600 dark:text-gray-400">Loading tools…</p>
    </div>

    <div class="section-card">
      <h4 class="text-lg font-semibold text-gray-900 dark:text-white mb-2">安全與限制</h4>
      <ul class="list-disc pl-5 text-sm text-gray-600 dark:text-gray-400 space-y-1">
        <li>工具全部標記 <code>readOnlyHint: true</code>，不接受建立／修改／刪除操作。</li>
        <li>API key 只能看到其綁定的 workspace/environment；跨 scope 呼叫會被拒。</li>
        <li><code>delivery_log</code>／<code>delivery_health</code> 與 REST 相同，僅平台管理員的已登入 session 可用。</li>
        <li>列表與歷史工具有上限；請依回傳的 <code>hasMore</code>／<code>oldest</code>／<code>oldestId</code> 縮小範圍再查。</li>
        <li>詳細範例與故障排除見 repo 的 <code>docs/MCP.md</code>。</li>
      </ul>
    </div>
  </div>
</template>
