<template>
  <div class="uptime-history">
    <!-- Header：標題＋區間平均＋區間切換（不換行、不撐滿整列） -->
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-4">
      <div class="flex items-baseline gap-3 min-w-0">
        <h3 class="font-medium whitespace-nowrap text-gray-900 dark:text-gray-100">
          {{ $t('Uptime History') }}
        </h3>
        <span v-if="averageUptime !== null" class="text-sm whitespace-nowrap text-gray-500" data-testid="uptime-history-average">
          {{ $t('Average uptime') }}
          <strong class="font-semibold" :class="uptimeTextClass(averageUptime)">{{ averageUptime.toFixed(2) }}%</strong>
        </span>
      </div>
      <div role="radiogroup" :aria-label="$t('Uptime History')" class="inline-flex shrink-0 rounded-md border border-gray-200 dark:border-gray-700 overflow-hidden text-xs" data-testid="uptime-history-range">
        <button
          v-for="option in rangeOptions"
          :key="option.value"
          type="button"
          role="radio"
          :aria-checked="selectedRange === option.value"
          :aria-label="option.label"
          :title="option.label"
          class="px-2.5 py-1 border-l first:border-l-0 border-gray-200 dark:border-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green-500"
          :class="selectedRange === option.value ? 'bg-green-600 text-white' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'"
          @click="selectedRange = option.value"
        >{{ option.value }}</button>
      </div>
    </div>

    <!-- 熱圖：一欄一週（橫向排開），列是星期；90 天只有 7 列高 -->
    <div
      class="uptime-history-grid grid gap-[3px]"
      :style="{ gridTemplateRows: 'auto repeat(7, auto)', gridTemplateColumns: 'auto', gridAutoFlow: 'column', gridAutoColumns: 'minmax(0, 1fr)', maxWidth: `${weeks.length * 31 + 32}px` }"
    >
      <span aria-hidden="true" />
      <span v-for="(label, row) in weekdayLabels" :key="`w${row}`" aria-hidden="true" class="pr-1.5 text-[10px] leading-none text-gray-500 flex items-center justify-end">
        {{ row % 2 === 1 ? label : '' }}
      </span>

      <template v-for="(week, weekIndex) in weeks" :key="weekIndex">
        <span aria-hidden="true" class="h-4 text-[10px] leading-none text-gray-500 whitespace-nowrap overflow-visible">{{ week.monthLabel }}</span>
        <template v-for="(day, dayIndex) in week.days" :key="dayIndex">
          <span v-if="day.isEmpty || !day.date" class="aspect-square w-full" />
          <button
            v-else
            type="button"
            class="aspect-square w-full rounded-[3px] flex items-center justify-center text-[9px] transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-500"
            :class="[getDayClass(day), selectedDate === dayKey(day) ? 'ring-2 ring-blue-400' : '']"
            :ref="el => { if (el) dayButtons[weekIndex * 7 + dayIndex] = el as HTMLButtonElement }"
            :tabindex="focusedDayIndex === weekIndex * 7 + dayIndex ? 0 : -1"
            :title="getDayTitle(day)"
            :aria-label="`${getDayTitle(day)} · ${$t('View heartbeats')}${selectedDate === dayKey(day) ? ` · ${$t('Selected')}` : ''}`"
            :aria-pressed="selectedDate === dayKey(day)"
            @keydown="onDayKeydown($event, weekIndex * 7 + dayIndex)"
            @focus="focusedDayIndex = weekIndex * 7 + dayIndex"
            @click="emit('day-selected', {date: dayKey(day), ...(day.uptime !== undefined ? {uptime: day.uptime} : {}), ...(day.incidents ? {incidents: day.incidents} : {})})"
          >
            <span v-if="showDayNumbers" class="opacity-50">
              {{ day.date.toISOString().slice(8, 10) }}
            </span>
          </button>
        </template>
      </template>
    </div>

    <!-- Legend -->
    <div class="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3 text-xs text-gray-600 dark:text-gray-400">
      <div class="flex items-center gap-1">
        <div class="w-3 h-3 rounded-sm bg-green-500" />
        <span>≥99% · {{ $t('No downtime') }}</span>
      </div>
      <div class="flex items-center gap-1">
        <div class="w-3 h-3 rounded-sm bg-yellow-500" />
        <span>95–99%</span>
      </div>
      <div class="flex items-center gap-1">
        <div class="w-3 h-3 rounded-sm bg-orange-500" />
        <span>90–95% · {{ $t('Some downtime') }}</span>
      </div>
      <div class="flex items-center gap-1">
        <div class="w-3 h-3 rounded-sm bg-red-500" />
        <span>&lt;90% · {{ $t('Major downtime') }}</span>
      </div>
      <div class="flex items-center gap-1">
        <div class="w-3 h-3 rounded-sm bg-gray-200 dark:bg-gray-700" />
        <span>{{ $t('Unknown') }}</span>
      </div>
    </div>

    <!-- Summary -->
    <div v-if="showSummary" class="mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
      <div class="px-3 py-2 bg-gray-50 dark:bg-gray-800 rounded flex items-baseline gap-2">
        <p class="text-lg font-bold text-green-500">{{ summary.healthyDays }}</p>
        <p class="text-xs text-gray-500">{{ $t('Days ≥99%') }}</p>
      </div>
      <div class="px-3 py-2 bg-gray-50 dark:bg-gray-800 rounded flex items-baseline gap-2">
        <p class="text-lg font-bold text-yellow-500">{{ summary.degradedDays }}</p>
        <p class="text-xs text-gray-500">{{ $t('Partial Days') }}</p>
      </div>
      <div class="px-3 py-2 bg-gray-50 dark:bg-gray-800 rounded flex items-baseline gap-2">
        <p class="text-lg font-bold text-red-500">{{ summary.outageDays }}</p>
        <p class="text-xs text-gray-500">{{ $t('Outage Days') }}</p>
      </div>
      <div class="px-3 py-2 bg-gray-50 dark:bg-gray-800 rounded flex items-baseline gap-2">
        <p class="text-lg font-bold text-gray-500">{{ summary.unknownDays }}</p>
        <p class="text-xs text-gray-500">{{ $t('Unknown') }}</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
interface DayData {
  date: Date | null
  uptime?: number // 0-100
  incidents?: number
  isEmpty?: boolean
}

interface DailyUptime {
  date: string
  uptime?: number
  incidents?: number
}

import { summarizeUptimeDays } from '~/utils/uptime-summary'

const props = withDefaults(defineProps<{
  data?: DailyUptime[]
  defaultRange?: number
  showDayNumbers?: boolean
  showSummary?: boolean
  selectedDate?: string | null
}>(), {
  defaultRange: 30,
  showDayNumbers: false,
  showSummary: true,
  selectedDate: null,
})
const emit = defineEmits<{ 'day-selected': [day: DailyUptime] }>()

const { t, locale } = (useI18n as any)()

function dayKey(day: DayData) {
  return day.date ? day.date.toISOString().slice(0, 10) : ''
}

const selectedRange = ref(props.defaultRange)
const rangeOptions = [
  { value: 7, label: t('7 days') },
  { value: 30, label: t('30 days') },
  { value: 60, label: t('60 days') },
  { value: 90, label: t('90 days') },
]

// 星期與月份標籤跟著介面語系（以 UTC 計，與格子一致）；2023-01-01 是星期日
const weekdayLabels = computed(() => {
  const format = new Intl.DateTimeFormat(locale.value, { weekday: 'narrow', timeZone: 'UTC' })
  return Array.from({ length: 7 }, (_, day) => format.format(new Date(Date.UTC(2023, 0, 1 + day))))
})

// Generate calendar days based on selected range
const calendarDays = computed<DayData[]>(() => {
  const days: DayData[] = []
  // Work in UTC so DST transitions neither drop nor repeat a calendar day.
  const now = new Date()
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const startDateMs = todayUtc - (selectedRange.value - 1) * 86_400_000

  // Pad with empty days to start on Sunday
  const startDay = new Date(startDateMs).getUTCDay()
  for (let i = 0; i < startDay; i++) {
    days.push({ date: null, isEmpty: true })
  }
  
  // Add actual days
  for (let i = 0; i < selectedRange.value; i++) {
    const date = new Date(startDateMs + i * 86_400_000)
    
    // Find data for this day
    const dayStr = date.toISOString().split('T')[0]
    const dayData = props.data?.find(d => d.date === dayStr)
    
    days.push({
      date,
      uptime: dayData?.uptime,
      incidents: dayData?.incidents,
    })
  }
  
  return days
})

/** 一欄一週；每欄第一個有日期的格子換月時，在欄頂標月份。 */
const weeks = computed(() => {
  const monthFormat = new Intl.DateTimeFormat(locale.value, { month: 'short', timeZone: 'UTC' })
  const out: { days: DayData[]; monthLabel: string }[] = []
  let lastMonth = -1
  for (let start = 0; start < calendarDays.value.length; start += 7) {
    const days = calendarDays.value.slice(start, start + 7)
    while (days.length < 7) days.push({ date: null, isEmpty: true })
    const first = days.find(day => day.date)?.date
    const month = first ? first.getUTCMonth() : lastMonth
    out.push({ days, monthLabel: first && month !== lastMonth ? monthFormat.format(first) : '' })
    lastMonth = month
  }
  return out
})

const averageUptime = computed(() => {
  const values = calendarDays.value.map(day => day.uptime).filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
})
function uptimeTextClass(value: number): string {
  return value >= 99 ? 'text-green-600 dark:text-green-400' : value >= 95 ? 'text-yellow-600' : value >= 90 ? 'text-orange-600' : 'text-red-600'
}

const dayButtons = ref<HTMLButtonElement[]>([])
const focusedDayIndex = ref<number | null>(null)
const validDayIndices = computed(() => calendarDays.value.map((day, index) => day.date ? index : -1).filter(index => index >= 0))
watch(validDayIndices, indices => {
  if (focusedDayIndex.value === null || !indices.includes(focusedDayIndex.value)) {
    focusedDayIndex.value = indices.length ? indices[indices.length - 1]! : null
  }
}, {immediate:true})
function focusDay(date: string) {
  const index = calendarDays.value.findIndex(day => dayKey(day) === date)
  if (index === -1) return
  focusedDayIndex.value = index
  nextTick(() => dayButtons.value[index]?.focus())
}
defineExpose({focusDay})
function onDayKeydown(event: KeyboardEvent, index: number) {
  // 版面是一欄一週：左右移一週、上下移一天，方向與畫面一致
  const step = event.key === 'ArrowLeft' ? -7 : event.key === 'ArrowRight' ? 7
    : event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
  if (!step) return
  const indices = validDayIndices.value
  const position = indices.indexOf(index)
  const target = indices[Math.max(0, Math.min(indices.length - 1, position + step))]
  if (target === undefined || target === index) return
  event.preventDefault()
  focusedDayIndex.value = target
  dayButtons.value[target]?.focus()
}

// Calculate summary
const summary = computed(() => summarizeUptimeDays(
  calendarDays.value.filter(d => d.date),
  calendarDays.value.filter(d => d.date).length,
))

function getDayClass(day: DayData): string {
  if (day.isEmpty || !day.date) {
    return 'bg-transparent'
  }
  
  if (day.uptime === undefined) {
    return 'bg-gray-200 dark:bg-gray-700'
  }
  
  if (day.uptime >= 99) {
    return 'bg-green-500 text-white'
  } else if (day.uptime >= 95) {
    return 'bg-yellow-500 text-white'
  } else if (day.uptime >= 90) {
    return 'bg-orange-500 text-white'
  }
  return 'bg-red-500 text-white'
}

function getDayTitle(day: DayData): string {
  if (!day.date) return ''
  
  const dateStr = day.date.toISOString().slice(0, 10)
  
  if (day.uptime === undefined) {
    return `${dateStr}: No data`
  }
  
  let title = `${dateStr}: ${day.uptime.toFixed(2)}% uptime`
  
  if (day.incidents) {
    title += ` (${day.incidents} incident${day.incidents > 1 ? 's' : ''})`
  }
  
  return title
}
</script>
