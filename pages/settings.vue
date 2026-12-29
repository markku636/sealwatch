<template>
  <div class="settings-page">
    <!-- Page Header -->
    <div class="mb-6">
      <h1 class="text-2xl font-bold text-primary">{{ $t('Settings') }}</h1>
    </div>

    <div class="flex flex-col lg:flex-row gap-6">
      <label class="lg:hidden flex flex-col gap-2 text-sm text-secondary">{{ $t('Settings section') }}<CommonAppNativeSelect :aria-label="$t('Settings section')" class="form-control w-full" v-model="selectedSettingsPage"><option v-for="item in settingsNav" :key="item.to" :value="item.to">{{ $t(item.label) }}</option></CommonAppNativeSelect></label>
      <!-- Settings Sidebar -->
      <div class="hidden lg:block lg:w-72 flex-shrink-0">
        <div class="settings-sidebar">
          <label class="settings-search">
            <UIcon name="i-heroicons-magnifying-glass" class="w-4 h-4 opacity-60" />
            <input v-model="navSearch" type="search" :placeholder="$t('Find a setting…')" :aria-label="$t('Find a setting')" />
          </label>
          <div v-for="group in visibleGroups" :key="group.label" class="settings-group">
            <p class="settings-group-label">{{ $t(group.label) }}</p>
            <nav class="space-y-1">
              <NuxtLink
                v-for="item in group.items"
                :key="item.to"
                :to="localePath(item.to)"
                class="settings-nav-item"
                :class="{ 'settings-nav-item-active': isActive(item.to) }"
              >
                <UIcon :name="item.icon" class="w-4 h-4 flex-shrink-0" />
                <span>{{ $t(item.label) }}</span>
              </NuxtLink>
            </nav>
          </div>
          <p v-if="!visibleGroups.length" class="text-xs text-secondary px-3 py-4">{{ $t('No matching settings.') }}</p>
        </div>
      </div>

      <!-- Settings Content -->
      <div class="flex-1 min-w-0">
        <div class="settings-content">
          <!-- Content Header -->
          <div v-if="currentPageTitle" class="settings-content-header">
            <div class="flex items-center gap-2 text-sm text-secondary">
              <NuxtLink :to="localePath('/settings/general')" class="hover:text-primary">{{ $t('Settings') }}</NuxtLink>
              <span>/</span>
              <span class="text-primary font-medium">{{ currentPageTitle }}</span>
            </div>
            <h2 class="text-xl font-semibold text-primary mt-1">{{ currentPageTitle }}</h2>
          </div>
          
          <!-- Content Body -->
          <div class="p-4 sm:p-6">
            <NuxtPage />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({
  middleware: ['auth']
})

const route = useRoute()
const router = useRouter()
// template 直接呼叫 localePath，切換語系後的 re-render 會取到正確前綴。
const localePath = useLocalePath()
const selectedSettingsPage = computed({get:()=>barePath.value,set:(value:string)=>{void router.push(localePath(value))}})

const navSearch = ref('')

const settingsNav = [
  { label: 'Bruno', to: '/settings/bruno', icon: 'i-heroicons-arrow-path-rounded-square' },
  { label: 'Workspaces', to: '/settings/workspaces', icon: 'i-heroicons-building-office-2' },
  { label: 'Profile', to: '/settings/profile', icon: 'i-heroicons-user-circle' },
  { label: 'General', to: '/settings/general', icon: 'i-heroicons-cog-6-tooth' },
  { label: 'Appearance', to: '/settings/appearance', icon: 'i-heroicons-paint-brush' },
  { label: 'Notifications', to: '/settings/notifications', icon: 'i-heroicons-bell' },
  { label: 'Reverse Proxy', to: '/settings/reverse-proxy', icon: 'i-heroicons-cloud' },
  { label: 'Security', to: '/settings/security', icon: 'i-heroicons-shield-check' },
  { label: 'Vulnerability DB', to: '/settings/vulnerability-db', icon: 'i-heroicons-shield-exclamation' },
  { label: 'Tags', to: '/settings/tags', icon: 'i-heroicons-tag' },
  { label: 'Monitor History', to: '/settings/monitor-history', icon: 'i-heroicons-clock' },
  { label: 'Nodes', to: '/settings/nodes', icon: 'i-heroicons-server-stack' },
  { label: 'Proxies', to: '/settings/proxies', icon: 'i-heroicons-server' },
  { label: 'Docker Hosts', to: '/settings/docker-hosts', icon: 'i-heroicons-cube' },
  { label: 'Remote Browsers', to: '/settings/remote-browsers', icon: 'i-heroicons-globe-alt' },
  { label: 'Variables & Keys', to: '/settings/secrets', icon: 'i-heroicons-key' },
  { label: 'API Keys', to: '/settings/api-keys', icon: 'i-heroicons-key' },
  { label: 'MCP', to: '/settings/mcp', icon: 'i-heroicons-cpu-chip' },
  { label: 'Backup / Restore', to: '/settings/backup', icon: 'i-heroicons-arrow-down-tray' },
  { label: 'About', to: '/settings/about', icon: 'i-heroicons-information-circle' },
]

// 去掉語系前綴（/zh-TW/settings/x → /settings/x），選單比對與標題才找得到目前頁面
const { localeCodes, t } = (useI18n as any)()
const barePath = computed(() => {
  const first = route.path.split('/')[1] || ''
  return (localeCodes?.value || []).includes(first) ? route.path.slice(first.length + 1) || '/' : route.path
})

onMounted(() => {
  // Redirect to general if accessing /settings directly
  if (barePath.value === '/settings' || barePath.value === '/settings/') {
    router.push(localePath('/settings/general'))
  }
})

const navGroups = [
  { label: 'Monitoring', keys: ['/settings/bruno', '/settings/tags', '/settings/monitor-history', '/settings/nodes', '/settings/proxies', '/settings/docker-hosts', '/settings/remote-browsers', '/settings/vulnerability-db'] },
  { label: 'Workspace', keys: ['/settings/workspaces', '/settings/notifications', '/settings/reverse-proxy'] },
  { label: 'Account & access', keys: ['/settings/profile', '/settings/security', '/settings/api-keys', '/settings/mcp'] },
  { label: 'Preferences', keys: ['/settings/general', '/settings/appearance'] },
  { label: 'System', keys: ['/settings/backup', '/settings/about'] },
]
const visibleGroups = computed(() => {
  const query = navSearch.value.trim().toLowerCase()
  return navGroups
    .map(group => ({
      label: group.label,
      items: settingsNav.filter(item => group.keys.includes(item.to) && (!query || item.label.toLowerCase().includes(query))),
    }))
    .filter(group => group.items.length)
})

const currentPageTitle = computed(() => {
  const item = settingsNav.find(i => i.to === barePath.value)
  return item ? t(item.label) : ''
})

const isActive = (path: string) => barePath.value === path
</script>

<style scoped>
/* 外層 <main> 已經有 px-4/6/8 py-8，這裡不再加內距（原本 1.5rem 疊上去，標題上方空了 56px） */
.settings-page {
  width: 100%;
}

.settings-sidebar {
  background-color: var(--bg-tertiary);
  border-radius: 0.75rem;
  padding: 1rem;
  position: sticky;
  top: 5rem;
  border: 1px solid var(--border-color);
  box-shadow: 0 12px 24px -12px var(--shadow-color);
}

.settings-group { margin-bottom: 1rem; }
.settings-group:last-of-type { margin-bottom: 0; }
.settings-group-label {
  font-size: 0.6875rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-tertiary);
  padding: 0.25rem 0.75rem 0.375rem;
  font-weight: 600;
}
.settings-search {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 1rem;
  padding: 0.5rem 0.75rem;
  border-radius: 0.5rem;
  border: 1px solid var(--border-color);
  background-color: var(--bg-primary);
}
.settings-search input {
  width: 100%;
  background: transparent;
  border: 0;
  outline: none;
  color: var(--text-primary);
  font-size: 0.875rem;
}
.settings-nav-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 0.75rem;
  border-radius: 0.5rem;
  color: var(--text-secondary);
  font-size: 0.875rem;
  transition: all 0.2s ease;
  border: 1px solid transparent;
}

.settings-nav-item:hover {
  color: var(--text-primary);
  background-color: var(--hover-bg);
}

.settings-nav-item-active {
  background-color: var(--uk-primary-soft);
  color: var(--uk-primary-text) !important;
  /* 選中的設定項目字重提高，讓淺色強調底上的文字更清晰（不改全域 accent 色）。 */
  font-weight: 600;
  border-color: var(--uk-primary-soft);
}

.settings-content {
  background-color: var(--bg-secondary);
  border-radius: 0.75rem;
  border: 1px solid var(--border-color);
  box-shadow: 0 12px 24px -12px var(--shadow-color);
}

/* 與下方內文的 p-4 sm:p-6 同一條左緣 */
.settings-content-header {
  padding: 1rem;
  border-bottom: 1px solid var(--border-color);
}
@media (min-width: 640px) {
  .settings-content-header { padding: 1rem 1.5rem; }
}

</style>
