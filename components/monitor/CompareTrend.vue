<script setup lang="ts">
/**
 * C8：競品基準趨勢（參考 DebugBear 的競品 benchmark 圖）。
 * 排程比較每次的心跳訊息都是「Compare A x/B y …」，伺服器取最近 200 筆解析成分數（原文不出 API），這裡畫兩條分數線，
 * 標出 B 超過 A 的時間點，並統計 A 領先的比例。不需要新資料表。
 */
import type { ComparePoint } from '#shared/compare-trend'

const props = defineProps<{ monitorId: number | string }>()
const { t } = (useI18n as any)()
const points = ref<ComparePoint[]>([])
const loading = ref(true)

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await $fetch<{ data: ComparePoint[] }>(`/api/v1/monitors/${props.monitorId}/ping-series`, { query: { series: 'compare' } })
    points.value = Array.isArray(result.data) ? result.data : []
  } catch { points.value = [] } finally { loading.value = false }
}
onMounted(load)
defineExpose({ load })

// 依容器寬度畫（viewBox 與實際寬度一致，不會留白或把文字拉變形）
const container = ref<HTMLElement | null>(null)
const width = ref(600)
let observer: ResizeObserver | null = null
onMounted(() => {
  if (typeof ResizeObserver === 'undefined' || !container.value) return
  observer = new ResizeObserver(entries => { const next = Math.round(entries[0]?.contentRect.width || 0); if (next > 0) width.value = Math.max(320, next) })
  observer.observe(container.value)
})
onUnmounted(() => observer?.disconnect())
const H = 160, PAD = 24
const x = (index: number) => points.value.length < 2 ? width.value / 2 : PAD + index * (width.value - PAD * 2) / (points.value.length - 1)
const y = (score: number) => H - PAD - score * (H - PAD * 2) / 100
const pathOf = (key: 'a' | 'b') => points.value.map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(point[key]).toFixed(1)}`).join(' ')
const stats = computed(() => {
  const total = points.value.length
  const led = points.value.filter(point => point.a >= point.b).length
  const last = points.value.at(-1)
  return { total, led, gap: last ? last.a - last.b : 0, overtakes: points.value.filter((point, index) => index > 0 && point.b > point.a && points.value[index - 1]!.a >= points.value[index - 1]!.b) }
})
const summary = computed(() => t('A led in {led} of {total} runs; latest gap {gap}.', { led: stats.value.led, total: stats.value.total, gap: stats.value.gap > 0 ? `+${stats.value.gap}` : String(stats.value.gap) }))
</script>

<template>
  <div ref="container" class="compare-trend" data-testid="compare-trend">
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <span class="font-medium text-sm">{{ t('Benchmark trend') }}</span>
      <span v-if="points.length" class="text-xs text-secondary" data-testid="compare-trend-summary">{{ summary }}</span>
    </div>
    <p v-if="loading" class="text-xs text-secondary">{{ t('Loading…') }}</p>
    <p v-else-if="points.length < 2" class="text-xs text-secondary">{{ t('The trend appears after two scheduled comparisons.') }}</p>
    <template v-else>
      <svg :viewBox="`0 0 ${width} ${H}`" :width="width" :height="H" class="max-w-full" role="img" :aria-label="summary">
        <line v-for="score in [0, 50, 100]" :key="score" :x1="PAD" :x2="width - PAD" :y1="y(score)" :y2="y(score)" class="trend-grid" />
        <text v-for="score in [0, 50, 100]" :key="`l${score}`" :x="2" :y="y(score) + 4" class="trend-label">{{ score }}</text>
        <path :d="pathOf('b')" class="trend-b" fill="none" />
        <path :d="pathOf('a')" class="trend-a" fill="none" />
        <circle v-for="point in stats.overtakes" :key="point.time" :cx="x(points.indexOf(point))" :cy="y(point.b)" r="4" class="trend-overtake" data-testid="compare-overtake">
          <title>{{ t('B overtook A at {time}', { time: new Date(point.time).toLocaleString() }) }}</title>
        </circle>
      </svg>
      <div class="flex flex-wrap gap-4 text-xs text-secondary">
        <span><span class="legend legend-a" /> A</span>
        <span><span class="legend legend-b" /> B</span>
        <span v-if="stats.overtakes.length"><span class="legend legend-overtake" /> {{ t('B overtook A ({count}×)', { count: stats.overtakes.length }) }}</span>
        <span>{{ new Date(points[0]!.time).toLocaleDateString() }} – {{ new Date(points.at(-1)!.time).toLocaleDateString() }}</span>
      </div>
    </template>
  </div>
</template>

<style scoped>
.trend-grid { stroke: var(--ui-border); stroke-dasharray: 3 3; }
.trend-label { font-size: 10px; fill: var(--ui-text-muted); }
.trend-a { stroke: var(--ui-primary); stroke-width: 2; }
.trend-b { stroke: var(--ui-warning); stroke-width: 2; stroke-dasharray: 5 3; }
.trend-overtake { fill: var(--ui-error); }
.legend { display: inline-block; width: 1rem; height: 0.2rem; vertical-align: middle; margin-inline-end: 0.25rem; }
.legend-a { background: var(--ui-primary); }
.legend-b { background: var(--ui-warning); }
.legend-overtake { width: 0.5rem; height: 0.5rem; border-radius: 999px; background: var(--ui-error); }
</style>
