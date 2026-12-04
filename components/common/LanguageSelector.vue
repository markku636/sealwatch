<script setup lang="ts">
/**
 * Language selector. Uses a searchable menu so 70+ locales stay usable.
 */
const { locale, locales, setLocale } = (useI18n as any)()
import { ensureLocaleMessages } from '~/composables/useLocaleMessages'
const route = useRoute()
const router = useRouter()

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
    // 保留既有 query/hash（?ws=&env=&rpage=…）。
    const savedQuery = JSON.parse(JSON.stringify(router.currentRoute.value.query || {})) as any
    const savedHash = router.currentRoute.value.hash || undefined
    // 官方 setLocale：載入訊息 + **setLocaleCookie** + navigate（prefix_except_default），
    // 之後點普通 NuxtLink，@nuxtjs/i18n route-locale-detect 才能確實把語系帶過去。
    await setLocale(value as Parameters<typeof setLocale>[0])
    try { (useNuxtApp() as any)._vueI18n?.setLocaleCookie?.(value) } catch {}
    const cur = router.currentRoute.value
    if (JSON.stringify(cur.query || {}) !== JSON.stringify(savedQuery) || (cur.hash || undefined) !== savedHash) {
      await router.replace({ path: cur.path, query: savedQuery, hash: savedHash })
    }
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
