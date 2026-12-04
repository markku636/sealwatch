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
    // 語系經路由傳遞：@nuxtjs/i18n setLocale 會自行 navigate 到語系前綴路徑，必須 await 避免 race。
    // 切換前捕捉既有 query/hash，切換後還原，不被吃掉（?ws=&env=&rpage=…）。
    const savedQuery = JSON.parse(JSON.stringify(route.query || {})) as any
    const savedHash = route.hash || undefined
    await setLocale(value as Parameters<typeof setLocale>[0])
    const cur = router.currentRoute.value
    const sameQuery = JSON.stringify(cur.query || {}) === JSON.stringify(savedQuery)
    if (!sameQuery || (cur.hash || undefined) !== savedHash) {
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
