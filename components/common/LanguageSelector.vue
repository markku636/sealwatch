<script setup lang="ts">
/**
 * Language selector. Uses a searchable menu so 70+ locales stay usable.
 */
const { locale, locales, setLocale } = (useI18n as any)()
import { ensureLocaleMessages } from '~/composables/useLocaleMessages'
const route = useRoute()
const router = useRouter()

/** 語系藏在路由前綴：切換時把目前頁面換到新語系路徑（預設 en 不帶前綴）。 */
function switchRouteLanguage(code: string) {
  try {
    const current = String(route.path || '/')
    const first = current.split('/')[1] || ''
    const known = (locales.value as Array<{ code: string }>).map(l => l.code)
    const stripped = known.includes(first) ? current.replace(new RegExp(`^/${first}(?=/|$)`), '') || '/' : current
    const target = code === 'en' ? stripped : `/${code}${stripped === '/' ? '' : stripped}`
    if (target !== current || String(route.fullPath) !== target) {
      // 語系經路由前綴傳遞，且保留既有 query（?ws=&env=&rpage=…）與 hash，不被切換語系吃掉。
      void router.push({ path: target, query: { ...route.query }, hash: route.hash || undefined })
    }
  } catch { /* 路由切換失敗不影響語言狀態 */ }
}

const availableLocales = computed(() => {
  const options = (locales.value as Array<{ code: string; name: string }>).map(l => ({
    label: l.name,
    value: l.code,
  }))
  return options.sort((a, b) => a.label.localeCompare(b.label))
})

async function persistLanguage(code: string) {
  try {
    await $fetch('/api/settings/appearance', { method: 'POST', body: { language: code } })
  } catch {
    // Public pages have no session; the selection still applies for this visit.
  }
}

const currentLocale = computed({
  get: () => locale.value,
  set: async (value: string) => {
    // 先載入該語系訊息再切換，避免 $t() 在切換瞬間回傳 key。
    await ensureLocaleMessages(value)
    setLocale(value as Parameters<typeof setLocale>[0])
    switchRouteLanguage(value)
    void persistLanguage(value)
  },
})
</script>

<template>
  <CommonAppSelect
    v-model="currentLocale"
    :items="availableLocales"
    value-key="value"
    label-key="label"
    searchable
    search-placeholder="Search language…"
    placeholder="Select language"
    class="w-full sm:w-56"
  />
</template>
