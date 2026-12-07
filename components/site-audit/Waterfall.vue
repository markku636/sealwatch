<script setup lang="ts">
/**
 * C5：請求 waterfall（參考 WebPageTest／GTmetrix）：每列一個請求，橫條是開始到結束的時間，
 * 直線標出 FCP、LCP 與 load；第三方請求另外上色。
 */
import type { WaterfallEntry } from '#shared/lab-metrics'

const props = defineProps<{ entries: WaterfallEntry[]; lab?: { fcpMs?: number | null; lcpMs?: number | null; loadMs?: number | null } }>()
const { t } = (useI18n as any)()

const span = computed(() => Math.max(1, ...props.entries.map(entry => entry.startMs + entry.durationMs), props.lab?.loadMs || 0, props.lab?.lcpMs || 0))
const pct = (ms: number) => `${Math.min(100, Math.max(0, ms / span.value * 100)).toFixed(2)}%`
const markers = computed(() => [
  { id: 'fcp', label: 'FCP', ms: props.lab?.fcpMs },
  { id: 'lcp', label: 'LCP', ms: props.lab?.lcpMs },
  { id: 'load', label: t('Load'), ms: props.lab?.loadMs },
].filter(marker => marker.ms != null && marker.ms > 0) as Array<{ id: string; label: string; ms: number }>)
function shortName(url: string): string {
  try { const parsed = new URL(url); const path = parsed.pathname.length > 1 ? parsed.pathname.split('/').filter(Boolean).at(-1) || parsed.pathname : '/'; return `${parsed.host}${path === '/' ? '/' : ` …/${path}`}` } catch { return url }
}
// sitespeed.io Coach 式：第三方依主機彙總（請求數、傳輸量），只看 waterfall 內的請求
const thirdPartyHosts = computed(() => {
  const byHost = new Map<string, { host: string; requests: number; bytes: number }>()
  for (const entry of props.entries) {
    if (!entry.thirdParty) continue
    let host = entry.url
    try { host = new URL(entry.url).host } catch { /* 保留原字串 */ }
    const row = byHost.get(host) || { host, requests: 0, bytes: 0 }
    row.requests++; row.bytes += entry.bytes
    byHost.set(host, row)
  }
  return [...byHost.values()].sort((a, b) => b.bytes - a.bytes || b.requests - a.requests).slice(0, 5)
})
const kb = (bytes: number) => bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`
const ms = (value: number) => value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${value} ms`
</script>

<template>
  <div class="waterfall" data-testid="waterfall">
    <div class="flex flex-wrap gap-3 text-xs text-tertiary mb-1">
      <span><span class="wf-legend wf-first" /> {{ t('First-party') }}</span>
      <span><span class="wf-legend wf-third" /> {{ t('Third-party') }}</span>
      <span v-for="marker in markers" :key="marker.id"><span class="wf-legend-line" :class="`wf-${marker.id}`" /> {{ marker.label }} {{ ms(marker.ms) }}</span>
    </div>
    <div v-if="thirdPartyHosts.length" class="flex flex-wrap gap-x-4 gap-y-1 text-xs mb-2" data-testid="waterfall-third-party">
      <span class="text-tertiary">{{ t('Top third-party hosts') }}:</span>
      <span v-for="row in thirdPartyHosts" :key="row.host"><span class="font-mono">{{ row.host }}</span> · {{ t('Requests: {count}', { count: row.requests }) }} · {{ kb(row.bytes) }}</span>
    </div>
    <div class="overflow-x-auto">
      <table class="wf-table">
        <tbody>
          <tr v-for="(entry, index) in entries" :key="`${index}-${entry.url}`" data-testid="waterfall-row">
            <td class="wf-name" :title="entry.url">{{ shortName(entry.url) }}</td>
            <td class="wf-meta">{{ entry.type }}</td>
            <td class="wf-meta text-end">{{ kb(entry.bytes) }}</td>
            <td class="wf-track">
              <span v-for="marker in markers" :key="marker.id" class="wf-marker" :class="`wf-${marker.id}`" :style="{ left: pct(marker.ms) }" />
              <span class="wf-bar" :class="entry.thirdParty ? 'wf-third' : 'wf-first'" :style="{ left: pct(entry.startMs), width: `max(2px, ${pct(entry.durationMs)})` }"
                :title="t('{start} → {end} ({duration})', { start: ms(entry.startMs), end: ms(entry.startMs + entry.durationMs), duration: ms(entry.durationMs) })" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.wf-table { width: 100%; min-width: 40rem; border-collapse: collapse; font-size: 0.75rem; }
.wf-table td { padding: 0.15rem 0.4rem; border-bottom: 1px solid color-mix(in srgb, var(--ui-border) 50%, transparent); white-space: nowrap; }
.wf-name { max-width: 16rem; overflow: hidden; text-overflow: ellipsis; font-family: ui-monospace, monospace; }
.wf-meta { color: var(--ui-text-muted); }
.wf-track { position: relative; width: 55%; min-width: 16rem; height: 1.1rem; }
.wf-bar { position: absolute; top: 0.3rem; height: 0.5rem; border-radius: 2px; }
.wf-first { background: var(--ui-primary); }
.wf-third { background: var(--ui-warning); }
.wf-marker { position: absolute; top: 0; bottom: 0; width: 1px; }
.wf-fcp { background: var(--ui-success); }
.wf-lcp { background: var(--ui-error); }
.wf-load { background: var(--ui-info, #3b82f6); }
.wf-legend { display: inline-block; width: 0.8rem; height: 0.5rem; border-radius: 2px; vertical-align: middle; }
.wf-legend-line { display: inline-block; width: 2px; height: 0.8rem; vertical-align: middle; }
</style>
