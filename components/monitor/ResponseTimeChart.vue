<script setup lang="ts">
/**
 * 回應時間圖（參考 Grafana／Datadog 的時間序列面板）：
 * - 依容器寬度繪製（viewBox＝實際像素，圓點與文字不會被拉變形）
 * - 平滑曲線＋主題色漸層、整齊的 Y 軸刻度（ms／s）、5–6 個時間刻度
 * - p95 虛線參考線、停機區段紅色底帶、超過 p95 的點琥珀色
 * - 滑鼠移入顯示十字線與提示（時間、回應時間、檢查次數、停機次數）
 * 每個資料點仍有 <circle><title>（與下方資料表一一對應，也給輔助技術用）。
 */
export interface ResponseTimePoint { time: string; ping: number; count: number; down: number }

const props = defineProps<{ points: ResponseTimePoint[]; period: '24h' | '7d' | '30d' | '1y'; score?: boolean; p95?: number | null }>()
const { t, locale } = (useI18n as any)()

const container = ref<HTMLElement | null>(null)
const width = ref(800)
let observer: ResizeObserver | null = null
onMounted(() => {
  if (typeof ResizeObserver === 'undefined' || !container.value) return
  observer = new ResizeObserver(entries => { const next = Math.round(entries[0]?.contentRect.width || 0); if (next > 0) width.value = Math.max(320, next) })
  observer.observe(container.value)
})
onUnmounted(() => observer?.disconnect())

const H = 220
const PAD = { left: 52, right: 12, top: 14, bottom: 28 }
const plotW = computed(() => Math.max(10, width.value - PAD.left - PAD.right))
const plotH = H - PAD.top - PAD.bottom

/** 1-2-2.5-5 序列的「好看」刻度 */
function niceStep(max: number, count = 4): number {
  const raw = Math.max(max, 1) / count
  const power = 10 ** Math.floor(Math.log10(raw))
  const unit = raw / power
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10) * power
}
const yMax = computed(() => {
  if (props.score) return 100
  const max = Math.max(1, ...props.points.map(point => Number(point.ping) || 0), props.p95 || 0)
  const step = niceStep(max)
  return Math.max(step, Math.ceil((max * 1.05) / step) * step)
})
const yTicks = computed(() => {
  const step = props.score ? 25 : niceStep(yMax.value)
  const ticks: number[] = []
  for (let value = 0; value <= yMax.value + 1e-9; value += step) ticks.push(Math.round(value))
  return ticks
})
const times = computed(() => props.points.map(point => Date.parse(point.time)))
const tMin = computed(() => Math.min(...times.value))
const tMax = computed(() => Math.max(...times.value))
const x = (time: number) => props.points.length < 2 || tMax.value === tMin.value ? PAD.left + plotW.value / 2 : PAD.left + (time - tMin.value) / (tMax.value - tMin.value) * plotW.value
const y = (value: number) => PAD.top + (1 - Math.min(Math.max(value, 0), yMax.value) / yMax.value) * plotH

const coords = computed(() => props.points.map((point, index) => ({
  ...point, index, x: x(times.value[index]!), y: y(Number(point.ping) || 0), ping: Math.round(Number(point.ping) || 0),
})))

// 兩點間隔超過中位間隔 3 倍就斷線（沒有資料的時段不要畫成一條斜線）
const segments = computed(() => {
  const list = coords.value
  if (list.length < 2) return list.length ? [list] : []
  const gaps = list.slice(1).map((point, index) => times.value[index + 1]! - times.value[index]!).sort((a, b) => a - b)
  const typical = gaps[Math.floor(gaps.length / 2)] || 0
  const result: Array<typeof list> = [[list[0]!]]
  for (let index = 1; index < list.length; index++) {
    if (typical && times.value[index]! - times.value[index - 1]! > typical * 3) result.push([])
    result.at(-1)!.push(list[index]!)
  }
  return result
})
/** 單調三次曲線（Fritsch–Carlson）：平滑但不會衝過資料點 */
function smoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 1) return `M${points[0]!.x},${points[0]!.y}`
  const n = points.length
  const dx = points.slice(1).map((point, i) => point.x - points[i]!.x)
  const slopes = points.slice(1).map((point, i) => (point.y - points[i]!.y) / (dx[i] || 1))
  const tangents = points.map((_, i) => i === 0 ? slopes[0]! : i === n - 1 ? slopes[n - 2]! : slopes[i - 1]! * slopes[i]! <= 0 ? 0 : (slopes[i - 1]! + slopes[i]!) / 2)
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) { tangents[i] = 0; tangents[i + 1] = 0; continue }
    const a = tangents[i]! / slopes[i]!, b = tangents[i + 1]! / slopes[i]!
    const sum = a * a + b * b
    if (sum > 9) { const scale = 3 / Math.sqrt(sum); tangents[i] = scale * a * slopes[i]!; tangents[i + 1] = scale * b * slopes[i]! }
  }
  let path = `M${points[0]!.x.toFixed(1)},${points[0]!.y.toFixed(1)}`
  for (let i = 0; i < n - 1; i++) {
    const p = points[i]!, q = points[i + 1]!, h = dx[i]! / 3
    path += ` C${(p.x + h).toFixed(1)},${(p.y + tangents[i]! * h).toFixed(1)} ${(q.x - h).toFixed(1)},${(q.y - tangents[i + 1]! * h).toFixed(1)} ${q.x.toFixed(1)},${q.y.toFixed(1)}`
  }
  return path
}
const linePaths = computed(() => segments.value.map(segment => smoothPath(segment)))
const areaPaths = computed(() => segments.value.map((segment, index) => segment.length < 2 ? '' :
  `${linePaths.value[index]} L${segment.at(-1)!.x.toFixed(1)},${PAD.top + plotH} L${segment[0]!.x.toFixed(1)},${PAD.top + plotH} Z`))

// 停機區段：每個有停機的 bucket 畫一條紅色底帶（寬度＝與相鄰點的一半間距）
const downBands = computed(() => {
  const list = coords.value
  return list.filter(point => point.down > 0).map(point => {
    const prev = list[point.index - 1], next = list[point.index + 1]
    const left = prev ? (prev.x + point.x) / 2 : point.x - 4
    const right = next ? (next.x + point.x) / 2 : point.x + 4
    return { x: Math.max(PAD.left, left), width: Math.max(3, Math.min(PAD.left + plotW.value, right) - Math.max(PAD.left, left)), key: point.time }
  })
})

const xTicks = computed(() => {
  if (props.points.length < 2) return []
  const count = Math.max(2, Math.min(6, Math.floor(plotW.value / 120)))
  return Array.from({ length: count + 1 }, (_, i) => {
    const time = tMin.value + (tMax.value - tMin.value) * i / count
    return { x: x(time), label: formatTick(time), anchor: i === 0 ? 'start' : i === count ? 'end' : 'middle' }
  })
})
function formatTick(time: number): string {
  const date = new Date(time)
  const options: Intl.DateTimeFormatOptions = props.period === '24h' ? { hour: '2-digit', minute: '2-digit', hour12: false }
    : props.period === '1y' ? { year: '2-digit', month: 'short' } : { month: 'numeric', day: 'numeric' }
  return new Intl.DateTimeFormat(locale.value || undefined, options).format(date)
}
function formatValue(value: number): string {
  if (props.score) return `${Math.round(value)}/100`
  return value >= 1000 ? `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)} s` : `${Math.round(value)} ms`
}
const formatTime = (time: string) => new Date(time).toLocaleString(locale.value || undefined)

function pointColor(point: { down: number; ping: number }): string {
  if (point.down > 0) return '#f87171'
  if (!props.score && props.p95 != null && point.ping > props.p95) return '#fbbf24'
  return 'var(--uk-primary, #10b981)'
}

// 提示：最接近滑鼠的資料點
const hover = ref<number | null>(null)
function onMove(event: PointerEvent): void {
  const svg = event.currentTarget as SVGSVGElement
  const box = svg.getBoundingClientRect()
  const px = (event.clientX - box.left) * (width.value / box.width)
  let best: number | null = null, bestDistance = Infinity
  for (const point of coords.value) { const distance = Math.abs(point.x - px); if (distance < bestDistance) { best = point.index; bestDistance = distance } }
  hover.value = best
}
const hovered = computed(() => hover.value === null ? null : coords.value[hover.value] || null)
const tooltipStyle = computed(() => {
  const point = hovered.value
  if (!point) return {}
  const left = point.x / width.value * 100
  return left > 70 ? { right: `${100 - left}%`, top: '0.25rem', marginRight: '0.75rem' } : { left: `${left}%`, top: '0.25rem', marginLeft: '0.75rem' }
})
const summary = computed(() => t('Response time chart'))
</script>

<template>
  <div ref="container" class="rt-chart relative" data-testid="response-time-chart">
    <svg :viewBox="`0 0 ${width} ${H}`" :width="width" :height="H" class="block max-w-full select-none" role="img" :aria-label="summary"
      @pointermove="onMove" @pointerleave="hover = null">
      <defs>
        <linearGradient id="rtFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" class="rt-stop-top" />
          <stop offset="100%" class="rt-stop-bottom" />
        </linearGradient>
      </defs>
      <!-- 停機底帶 -->
      <rect v-for="band in downBands" :key="band.key" :x="band.x" :y="PAD.top" :width="band.width" :height="plotH" class="rt-down-band" />
      <!-- Y 軸格線與刻度 -->
      <g v-for="tick in yTicks" :key="tick">
        <line :x1="PAD.left" :x2="PAD.left + plotW" :y1="y(tick)" :y2="y(tick)" class="rt-grid" :class="{ 'rt-grid-base': tick === 0 }" />
        <text :x="PAD.left - 8" :y="y(tick) + 4" text-anchor="end" class="rt-axis">{{ formatValue(tick) }}</text>
      </g>
      <!-- X 軸時間刻度 -->
      <text v-for="tick in xTicks" :key="tick.x" :x="tick.x" :y="H - 8" :text-anchor="tick.anchor" class="rt-axis">{{ tick.label }}</text>
      <!-- p95 參考線 -->
      <g v-if="!score && p95 != null && p95 > 0 && p95 <= yMax">
        <line :x1="PAD.left" :x2="PAD.left + plotW" :y1="y(p95)" :y2="y(p95)" class="rt-p95" />
        <text :x="PAD.left + plotW - 4" :y="y(p95) - 5" text-anchor="end" class="rt-p95-label">p95 {{ formatValue(p95) }}</text>
      </g>
      <!-- 面積與曲線 -->
      <path v-for="(area, index) in areaPaths" :key="`a${index}`" :d="area" fill="url(#rtFill)" />
      <path v-for="(line, index) in linePaths" :key="`l${index}`" :d="line" class="rt-line" />
      <!-- 十字線 -->
      <line v-if="hovered" :x1="hovered.x" :x2="hovered.x" :y1="PAD.top" :y2="PAD.top + plotH" class="rt-crosshair" />
      <!-- 資料點：一般點很淡，慢與停機的點醒目 -->
      <circle v-for="point in coords" :key="point.time" :cx="point.x" :cy="point.y"
        :r="hovered?.index === point.index ? 5 : point.down > 0 || pointColor(point) === '#fbbf24' ? 3.5 : 2"
        :fill="pointColor(point)" class="rt-point" :class="{ 'rt-point-muted': pointColor(point).startsWith('var(') && hovered?.index !== point.index }">
        <title>{{ formatTime(point.time) }}: {{ point.ping }}{{ score ? '/100' : 'ms' }}</title>
      </circle>
    </svg>
    <div v-if="hovered" class="rt-tooltip" :style="tooltipStyle" role="status" data-testid="response-time-tooltip">
      <div class="font-medium">{{ formatTime(hovered.time) }}</div>
      <div><span class="rt-swatch" :style="{ background: pointColor(hovered) }" /> {{ formatValue(hovered.ping) }}</div>
      <div class="text-tertiary">{{ t('Checks') }}: {{ hovered.count }}<template v-if="hovered.down"> · <span class="text-red-400">{{ t('Down') }}: {{ hovered.down }}</span></template></div>
    </div>
  </div>
</template>

<style scoped>
.rt-chart { color: var(--text-tertiary); }
.rt-stop-top { stop-color: var(--uk-primary, #10b981); stop-opacity: 0.28; }
.rt-stop-bottom { stop-color: var(--uk-primary, #10b981); stop-opacity: 0.02; }
.rt-line { fill: none; stroke: var(--uk-primary, #10b981); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.rt-grid { stroke: var(--border-color); stroke-dasharray: 3 4; }
.rt-grid-base { stroke-dasharray: none; }
.rt-axis { font-size: 11px; fill: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.rt-p95 { stroke: #f59e0b; stroke-width: 1; stroke-dasharray: 6 4; opacity: 0.8; }
.rt-p95-label { font-size: 10px; fill: #d97706; font-weight: 600; }
.rt-down-band { fill: #ef4444; opacity: 0.12; }
.rt-crosshair { stroke: var(--text-tertiary); stroke-width: 1; stroke-dasharray: 2 3; }
.rt-point { stroke: var(--bg-card, #fff); stroke-width: 1.5; transition: r 0.1s; }
.rt-point-muted { opacity: 0; }
.rt-tooltip { position: absolute; z-index: 10; pointer-events: none; min-width: 9rem; padding: 0.4rem 0.6rem; font-size: 0.75rem; line-height: 1.35;
  background: var(--bg-card); color: var(--text-primary); border: 1px solid var(--border-color); border-radius: 0.5rem; box-shadow: 0 6px 18px var(--shadow-color); }
.rt-swatch { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; margin-inline-end: 0.25rem; vertical-align: middle; }
</style>
