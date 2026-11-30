<template>
  <div class="uptime-history">
    <!-- Header -->
    <div class="flex items-center justify-between mb-4">
      <h3 class="font-medium text-gray-900 dark:text-gray-100">
        {{ $t('Uptime History') }}
      </h3>
      <USelect
        v-model="selectedRange"
        :items="rangeOptions"
        value-key="value"
        label-key="label"
        size="sm"
        class="w-32"
      />
    </div>

    <!-- Days Grid -->
    <div class="grid grid-cols-7 gap-1 sm:gap-2">
      <!-- Day Labels -->
      <div
        v-for="day in dayLabels"
        :key="day"
        class="text-center text-xs text-gray-500 pb-1"
      >
        {{ day }}
      </div>

      <!-- Calendar Days -->
      <template v-for="(day, index) in calendarDays" :key="index">
        <div
          v-if="day.isEmpty || !day.date"
          class="aspect-square rounded-sm bg-transparent"
        />
        <button
          v-else
          type="button"
          class="aspect-square rounded-sm flex items-center justify-center text-xs w-full transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-500"
          :class="[getDayClass(day), selectedDate === dayKey(day) ? 'ring-2 ring-blue-400' : '']"
          :ref="el => { if (el) dayButtons[index] = el as HTMLButtonElement }"
          :tabindex="focusedDayIndex === index ? 0 : -1"
          :title="getDayTitle(day)"
          :aria-label="`${getDayTitle(day)} · ${$t('View heartbeats')}${selectedDate === dayKey(day) ? ` · ${$t('Selected')}` : ''}`"
          :aria-pressed="selectedDate === dayKey(day)"
          @keydown="onDayKeydown($event, index)"
          @focus="focusedDayIndex = index"
          @click="emit('day-selected', {date: dayKey(day), ...(day.uptime !== undefined ? {uptime: day.uptime} : {}), ...(day.incidents ? {incidents: day.incidents} : {})})"
        >
          <span v-if="showDayNumbers" class="opacity-50">
            {{ day.date.toISOString().slice(8, 10) }}
          </span>
        </button>
      </template>
    </div>

    <!-- Legend -->
    <div class="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 mt-4 text-xs">
      <div class="flex items-center gap-1">
        <div class="w-3 h-3 rounded-sm bg-green-500" />
        <span>≥99% · {{ $t('No downtime') }}</span>
      </div>
      <div class="flex items-center gap-1">
        <div class="w-3 h-3 rounded-sm bg-yellow-500" />
        <span>95–99% · {{ $t('Some downtime') }}</span>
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
    <div v-if="showSummary" class="mt-4 grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
      <div class="p-2 bg-gray-50 dark:bg-gray-800 rounded">
        <p class="text-lg font-bold text-green-500">{{ summary.uptimeDays }}</p>
        <p class="text-xs text-gray-500">{{ $t('Days 100%') }}</p>
      </div>
      <div class="p-2 bg-gray-50 dark:bg-gray-800 rounded">
        <p class="text-lg font-bold text-yellow-500">{{ summary.partialDays }}</p>
        <p class="text-xs text-gray-500">{{ $t('Partial Days') }}</p>
      </div>
      <div class="p-2 bg-gray-50 dark:bg-gray-800 rounded">
        <p class="text-lg font-bold text-red-500">{{ summary.downtimeDays }}</p>
        <p class="text-xs text-gray-500">{{ $t('Outage Days') }}</p>
      </div>
      <div class="p-2 bg-gray-50 dark:bg-gray-800 rounded">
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

const { t } = (useI18n as any)()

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

const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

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
  const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1
    : event.key === 'ArrowUp' ? -7 : event.key === 'ArrowDown' ? 7 : 0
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
const summary = computed(() => {
  const validDays = calendarDays.value.filter(d => d.date && d.uptime !== undefined)
  
  return {
    uptimeDays: validDays.filter(d => d.uptime === 100).length,
    partialDays: validDays.filter(d => d.uptime !== undefined && d.uptime > 0 && d.uptime < 100).length,
    downtimeDays: validDays.filter(d => d.uptime === 0).length,
    unknownDays: calendarDays.value.filter(d => d.date).length - validDays.length,
  }
})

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
