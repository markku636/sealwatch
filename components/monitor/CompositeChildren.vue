<script setup lang="ts">
/**
 * 組合監控的子監控即時狀態（P3-D8）。資料來自 GET /api/v1/monitors/:id/composite，
 * 伺服器即時計算、不落地；心跳只存檢查碼，這裡補上「是哪幾個子監控造成的」。
 */
interface Child { id: number; name: string | null; type: string | null; status: number | null; checkedAt: string | null; available: boolean; counted: boolean }
interface Composite { rule?: 'all' | 'any' | 'atLeast'; min?: number; result?: { status: number; up: number; down: number; counted: number }; children: Child[]; configError?: string }

const props = defineProps<{ monitorId: number }>()
const { t } = (useI18n as any)()
const data = ref<Composite | null>(null)
const loading = ref(false)
const error = ref('')

async function load() {
  loading.value = true
  error.value = ''
  try {
    const response = await $fetch<{ data: Composite }>(`/api/v1/monitors/${props.monitorId}/composite`)
    data.value = response.data
  } catch (failure: any) {
    error.value = failure?.data?.message || t('Failed to load')
  } finally {
    loading.value = false
  }
}
onMounted(load)
defineExpose({ load })

const ruleLabel = computed(() => {
  if (!data.value?.rule) return ''
  if (data.value.rule === 'all') return t('All must be up')
  if (data.value.rule === 'any') return t('At least one up')
  return t('At least {n} up', { n: data.value.min })
})
const STATUS = { 0: 'down', 1: 'up', 2: 'pending', 3: 'maintenance' } as const
function statusKey(child: Child): string {
  if (!child.available) return 'unavailable'
  return STATUS[child.status as keyof typeof STATUS] || 'pending'
}
</script>

<template>
  <div class="section-card space-y-3" data-testid="composite-children-card" :aria-busy="loading">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="section-title !mb-0">{{ $t('Combined monitors') }}</h2>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="load">{{ $t('Refresh') }}</button>
    </div>
    <p v-if="error" role="alert" class="text-sm text-red-400">{{ error }}</p>
    <p v-else-if="data?.configError" role="alert" class="text-sm text-red-400">{{ data.configError }}</p>
    <template v-else-if="data">
      <p class="text-sm text-secondary" data-testid="composite-summary">
        {{ ruleLabel }} · {{ $t('{up} of {counted} counted monitors up', { up: data.result?.up ?? 0, counted: data.result?.counted ?? 0 }) }}
      </p>
      <ul class="divide-y divide-[var(--border-color)]">
        <li v-for="child in data.children" :key="child.id" class="flex items-center gap-3 py-2 text-sm" data-testid="composite-child">
          <span class="inline-block w-2.5 h-2.5 rounded-full flex-shrink-0" :class="`composite-dot-${statusKey(child)}`" aria-hidden="true" />
          <NuxtLink v-if="child.available" :to="`/monitors/${child.id}`" class="link truncate">{{ child.name }}</NuxtLink>
          <span v-else class="text-tertiary truncate">#{{ child.id }} · {{ $t('Paused, deleted or not in this environment') }}</span>
          <span class="ml-auto text-xs uppercase text-tertiary">{{ $t(statusKey(child)) }}</span>
          <span v-if="child.available && !child.counted" class="text-xs text-tertiary" :title="$t('Maintenance and pending monitors are not counted')">{{ $t('not counted') }}</span>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.composite-dot-up { background: #10b981; }
.composite-dot-down { background: #ef4444; }
.composite-dot-maintenance { background: #3b82f6; }
.composite-dot-pending { background: #f59e0b; }
.composite-dot-unavailable { background: #9ca3af; }
</style>
