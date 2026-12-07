<template>
  <div class="lab-metrics" data-testid="lab-metrics">
    <div class="flex items-baseline justify-between gap-2 mb-2">
      <h4 class="text-sm font-semibold">
        {{ $t('Real-browser lab metrics') }}
        <span v-if="score !== null" class="lab-score ms-2" :class="scoreClass" data-testid="lab-score" :title="lab.device === 'mobile' ? $t('Lighthouse-style performance score (mobile curves, without Speed Index)') : $t('Lighthouse-style performance score (desktop weights, without Speed Index)')">{{ score }}</span>
        <span class="text-xs text-tertiary ms-2" data-testid="lab-conditions">{{ conditions }}</span>
      </h4>
      <span class="text-xs text-tertiary">{{ $t('{requests} requests · {weight} KB ({third} KB third-party)', { requests: lab.requests, weight: kb(lab.transferBytes), third: kb(lab.thirdPartyBytes) }) }}</span>
    </div>
    <div class="grid grid-cols-2 gap-2" :class="tiles.length > 4 ? 'sm:grid-cols-5' : 'sm:grid-cols-4'">
      <div v-for="tile in tiles" :key="tile.id" class="lab-tile" :class="tile.rating ? `lab-${tile.rating}` : ''" :data-testid="`lab-${tile.id}`">
        <div class="text-xs text-toned">{{ $t(tile.label) }}</div>
        <div class="text-lg font-semibold">{{ tile.text }}</div>
        <div v-if="tile.rating" class="text-xs">{{ ratingLabel(tile.rating) }}</div>
      </div>
    </div>
    <SiteAuditFilmstrip v-if="lab.filmstrip?.length" :rows="[{ label: '', frames: lab.filmstrip }]" class="mt-3" />
    <details v-if="lab.waterfall?.length" class="mt-3" data-testid="lab-waterfall">
      <summary class="cursor-pointer text-sm font-medium">{{ $t('Request waterfall ({count})', { count: lab.waterfall.length }) }}</summary>
      <SiteAuditWaterfall :entries="lab.waterfall" :lab="lab" class="mt-2" />
    </details>
    <p v-if="lab.blockedRequests" class="text-xs text-tertiary mt-1">{{ $t('{count} requests to private addresses were blocked during the measurement.', { count: lab.blockedRequests }) }}</p>
  </div>
</template>

<script setup lang="ts">
import { labScore, rateLab, type LabMetrics, type LabRating } from '#shared/lab-metrics'

const props = defineProps<{ lab: LabMetrics }>()
const { t } = (useI18n as any)()
const ms = (value: number | null) => value == null ? '—' : value >= 1000 ? `${Math.round(value / 100) / 10} s` : `${value} ms`
const kb = (bytes: number) => Math.round(bytes / 1024)
const score = computed(() => props.lab.score ?? labScore(props.lab, props.lab.device))
const conditions = computed(() => {
  const device = props.lab.device === 'mobile' ? t('Mobile') : t('Desktop')
  if (!props.lab.runs || props.lab.runs < 2) return device
  const lcps = (props.lab.runLcpMs || []).filter((value): value is number => value != null)
  const range = lcps.length > 1 ? t('LCP {min}–{max}', { min: ms(Math.min(...lcps)), max: ms(Math.max(...lcps)) }) : ''
  return [device, t('median of {runs} runs', { runs: props.lab.runs }), range].filter(Boolean).join(' · ')
})
const scoreClass = computed(() => score.value === null ? '' : score.value >= 90 ? 'lab-good' : score.value >= 50 ? 'lab-needs-improvement' : 'lab-poor')
const tiles = computed(() => [
  { id: 'lcp', label: 'Largest Contentful Paint', text: ms(props.lab.lcpMs), rating: rateLab('lcpMs', props.lab.lcpMs) },
  { id: 'cls', label: 'Cumulative Layout Shift', text: props.lab.cls == null ? '—' : String(props.lab.cls), rating: rateLab('cls', props.lab.cls) },
  { id: 'tbt', label: 'Total Blocking Time', text: ms(props.lab.tbtMs), rating: rateLab('tbtMs', props.lab.tbtMs) },
  { id: 'fcp', label: 'First Contentful Paint', text: ms(props.lab.fcpMs), rating: rateLab('fcpMs', props.lab.fcpMs) },
  ...(props.lab.ttfbMs != null ? [{ id: 'ttfb', label: 'Time to First Byte', text: ms(props.lab.ttfbMs), rating: rateLab('ttfbMs', props.lab.ttfbMs) }] : []),
])
function ratingLabel(rating: LabRating): string {
  return rating === 'good' ? t('Good') : rating === 'poor' ? t('Poor') : t('Needs improvement')
}
</script>

<style scoped>
.lab-score { display: inline-block; min-width: 2.25rem; text-align: center; border: 2px solid; border-radius: 999px; padding: 0 0.4rem; font-size: 0.8rem; }
.lab-tile { border: 1px solid var(--ui-border); border-radius: 0.5rem; padding: 0.5rem 0.75rem; }
.lab-good { border-color: color-mix(in srgb, var(--ui-success) 50%, transparent); color: var(--ui-success); }
.lab-needs-improvement { border-color: color-mix(in srgb, var(--ui-warning) 60%, transparent); color: var(--ui-warning); }
.lab-poor { border-color: color-mix(in srgb, var(--ui-error) 60%, transparent); color: var(--ui-error); }
.lab-tile .text-toned { color: var(--ui-text-toned); }
</style>
