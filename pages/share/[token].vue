<script setup lang="ts">
/** C11：公開的唯讀分享頁（不需登入）。目前只有網站比對結果。 */
definePageMeta({ layout: false })

const route = useRoute()
const { t, locale } = (useI18n as any)()
const token = computed(() => String(route.params.token || ''))
const { data, error } = await useFetch<{ ok: boolean; data: { kind: string; title: string; payload: any; createdAt: string; expiresAt: string } }>(
  () => `/api/public/shares/${token.value}`, { key: `share-${token.value}` },
)
const snapshot = computed(() => data.value?.data || null)
const fmt = (value: string) => { try { return new Date(value).toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' }) } catch { return value } }
useHead(() => ({
  title: snapshot.value ? `${snapshot.value.title} · SealWatch` : t('Shared report · SealWatch'),
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
}))
</script>

<template>
  <div class="min-h-screen share-page">
    <header class="share-header">
      <div class="max-w-6xl mx-auto px-4 py-3 flex items-center gap-3">
        <img src="/sealwatch-mark.svg" alt="" class="h-8 w-8" />
        <span class="font-semibold">SealWatch</span>
        <span class="text-sm text-toned">· {{ $t('Shared report') }}</span>
      </div>
    </header>
    <main class="max-w-6xl mx-auto px-4 py-6">
      <div v-if="error || !snapshot" class="section-card text-center py-12" data-testid="share-missing">
        <h1 class="text-xl font-semibold mb-2">{{ $t('This shared link does not exist or has expired') }}</h1>
        <p class="text-sm text-toned">{{ $t('Ask the person who shared it for a new link.') }}</p>
      </div>
      <template v-else>
        <h1 class="text-2xl font-bold mb-1" data-testid="share-title">{{ snapshot.title }}</h1>
        <p class="text-sm text-toned mb-4">{{ $t('Captured {date} · link expires {expires}', { date: fmt(snapshot.createdAt), expires: fmt(snapshot.expiresAt) }) }}</p>
        <div class="section-card">
          <SiteAuditCompareResult v-if="snapshot.kind === 'site-compare'" :sites="snapshot.payload.sites" :baseline-index="snapshot.payload.baselineIndex" />
          <SecurityScanSharedReport v-else-if="snapshot.kind === 'security-scan'" :report="snapshot.payload.report" />
        </div>
        <p class="text-xs text-tertiary mt-4">{{ $t('A read-only snapshot. URLs are shown without query strings, and internal monitor names are hidden.') }}</p>
      </template>
    </main>
  </div>
</template>

<style scoped>
.share-page { background: var(--bg-primary); color: var(--text-primary); }
.share-header { border-bottom: 1px solid var(--border-color); background: var(--bg-secondary); }
</style>
