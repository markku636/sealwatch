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
    const app = useNuxtApp() as any
    const savedQuery = JSON.parse(JSON.stringify(router.currentRoute.value.query || {})) as any
    const savedHash = router.currentRoute.value.hash || undefined
    // 語系經路由傳遞，且保留既有 query/hash（?ws=&env=&rpage=…）。
    // 用 @nuxtjs/i18n __setLocale 只切語系「不自行 navigate」，路由由我們控管，避免 race 把 query 吃掉。
    if (typeof app._vueI18n?.__setLocale === 'function') {
      app._vueI18n.__setLocale(value)
    } else {
      await setLocale(value as Parameters<typeof setLocale>[0])
    }
    const current = router.currentRoute.value.path
    const first = current.split('/')[1] || ''
    const known = (locales.value as Array<{ code: string }>).map(l => l.code)
    const stripped = known.includes(first) ? current.replace(new RegExp(`^/${first}(?=/|$)`), '') || '/' : current
    const target = value === 'en' ? stripped : `/${value}${stripped === '/' ? '' : stripped}`
    await router.push({ path: target, query: savedQuery, hash: savedHash })
    // __setLocale 不會觸發 i18n route middleware 的 await；確保最終 query 仍在。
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
