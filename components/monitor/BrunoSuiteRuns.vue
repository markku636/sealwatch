<template>
  <!-- bruno-suite 監控：最近幾次檢查，每次每個 collection 一份逐步報告（計劃書 20261212-0010 §3.4） -->
  <section id="bruno-runs" class="section-card space-y-4 scroll-mt-24" data-testid="bruno-suite-runs">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h3 class="section-title !mb-0">{{ $t('Collection reports') }}</h3>
      <button type="button" class="btn btn-secondary text-sm px-3 py-1.5" :disabled="loading" :aria-label="$t('Refresh')" data-testid="bruno-suite-runs-refresh" @click="load()">
        <UIcon name="i-heroicons-arrow-path" class="w-4 h-4" :class="{ 'animate-spin': loading }" /><span class="hidden sm:inline ml-1">{{ $t('Refresh') }}</span>
      </button>
    </div>
    <p v-if="error" role="alert" class="text-sm text-red-600 dark:text-red-400">{{ error }}</p>
    <p v-if="loading && !checks.length" class="text-sm text-secondary">{{ $t('Loading…') }}</p>
    <MonitorDetailReportEmpty
      v-else-if="!checks.length"
      :monitor="monitor" :title="$t('No collection report yet')" :last-check-at="lastCheckAt" :can-edit="canEdit" :checking-now="checkingNow"
      @check-now="emit('check-now')" @resume="emit('resume')"
    />
    <template v-else>
      <!-- 歷史：最近的檢查，點一筆換成那次的報告 -->
      <div class="space-y-1">
        <p class="text-xs font-medium text-gray-600 dark:text-gray-400">{{ $t('Recent checks') }}</p>
        <div class="flex gap-2 overflow-x-auto pb-1" role="listbox" :aria-label="$t('Recent checks')" data-testid="bruno-suite-check-list">
          <button
            v-for="(check, index) in checks" :key="check.key" type="button" role="option" :aria-selected="check.key === selectedKey"
            class="shrink-0 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors"
            :class="check.key === selectedKey ? 'border-[var(--uk-primary)] bg-[var(--bg-tertiary)]' : 'border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800'"
            data-testid="bruno-suite-check" :data-check-key="check.key" @click="select(check.key)"
          >
            <span class="flex items-center gap-1.5">
              <span class="inline-block w-2 h-2 rounded-full" :class="dotClass(check.status)" aria-hidden="true"></span>
              <span class="font-semibold" :class="statusClass(check.status)">{{ statusLabel(check.status) }}</span>
              <span v-if="index === 0" class="text-gray-500 dark:text-gray-400">· {{ $t('detailLatestReport') }}</span>
              <span v-if="check.trial" class="text-gray-500 dark:text-gray-400">· {{ $t('Trial') }}</span>
            </span>
            <span class="block text-gray-600 dark:text-gray-400 tabular-nums">{{ check.startedAt ? format(check.startedAt) : '—' }}</span>
          </button>
          <button v-if="nextCursor" type="button" class="shrink-0 btn btn-secondary btn-sm self-center" :disabled="loading" data-testid="bruno-suite-check-more" @click="load(true)">{{ $t('Older') }}</button>
        </div>
      </div>

      <!-- 這次檢查：每個 collection 一列，展開看逐步結果 -->
      <ol v-if="selected" class="space-y-2" data-testid="bruno-suite-collections">
        <li v-for="item in selected.collections" :key="item.report.id" class="rounded-lg border border-gray-200 dark:border-gray-700" data-testid="bruno-suite-collection" :data-suite-id="item.suiteId">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
            <button type="button" class="flex w-full min-w-0 items-center gap-2 text-left sm:w-auto sm:flex-1" :aria-expanded="expanded.has(item.report.id)" data-testid="bruno-suite-collection-toggle" @click="toggle(item.report.id)">
              <UIcon :name="expanded.has(item.report.id) ? 'i-heroicons-chevron-down' : 'i-heroicons-chevron-right'" class="w-4 h-4 shrink-0 text-gray-500 dark:text-gray-400" aria-hidden="true" />
              <span class="shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold bg-gray-100 dark:bg-gray-800" :class="statusClass(item.report.status)">{{ statusLabel(item.report.status) }}</span>
              <span class="truncate font-medium text-gray-900 dark:text-gray-100">{{ item.name }}</span>
            </button>
            <span class="pl-6 text-xs text-gray-600 dark:text-gray-400 tabular-nums sm:pl-0" data-testid="bruno-suite-collection-counts">
              {{ $t('{passed} passed / {failed} failed / {skipped} skipped', { passed: item.report.summary?.passed ?? 0, failed: item.report.summary?.failed ?? 0, skipped: item.report.summary?.skipped ?? 0 }) }}
              · {{ item.report.summary?.durationMs ?? 0 }} ms
            </span>
          </div>
          <div v-if="expanded.has(item.report.id)" class="border-t border-gray-200 dark:border-gray-700 px-3 py-3 space-y-3">
            <div class="flex flex-wrap gap-2 text-sm [&>*]:text-xs sm:[&>*]:text-sm">
              <NuxtLink v-if="item.attached && canEdit" :to="`/bruno-tests/${item.suiteId}`" class="btn btn-secondary btn-sm" data-testid="bruno-suite-collection-edit">{{ $t('Edit collection') }}</NuxtLink>
              <a class="btn btn-secondary btn-sm" :href="exportUrl(item, 'json')" data-testid="bruno-suite-download-json">{{ $t('btDownloadJson') }}</a>
              <a class="btn btn-secondary btn-sm" :href="exportUrl(item, 'csv')" data-testid="bruno-suite-download-csv">{{ $t('btDownloadCsv') }}</a>
              <a class="btn btn-secondary btn-sm" :href="exportUrl(item, 'html')" data-testid="bruno-suite-download-html">{{ $t('btDownloadHtml') }}</a>
            </div>
            <p v-if="!item.attached" class="text-xs text-gray-600 dark:text-gray-400">{{ $t('This collection is no longer attached to this monitor.') }}</p>
            <BrunoRunReport :report="item.report" hide-summary />
          </div>
        </li>
      </ol>
    </template>
  </section>
</template>

<script setup lang="ts">
import BrunoRunReport from '../bruno/RunReport.vue'

interface CollectionResult { suiteId: number; name: string; attached: boolean; report: any }
interface SuiteCheck { key: string; monitorRunId: string | null; trial: boolean; status: string; startedAt: string | null; finishedAt: string | null; collections: CollectionResult[] }

const props = defineProps<{
  monitor: any
  canEdit: boolean
  checkingNow: boolean
  lastCheckAt: string | null
}>()
const emit = defineEmits<{ (e: 'check-now' | 'resume'): void }>()
const { t } = (useI18n as any)()
const { format } = useDisplayTimezone()

const checks = ref<SuiteCheck[]>([])
const loading = ref(false)
const error = ref('')
const nextCursor = ref<string | null>(null)
const selectedKey = ref<string | null>(null)
const expanded = ref<Set<string>>(new Set())
/** 使用者自己點過某次檢查：重新整理時停在那次；沒點過就跟著最新一次 */
const picked = ref(false)
const selected = computed(() => checks.value.find(check => check.key === selectedKey.value) || checks.value[0] || null)

function statusClass(status: string): string {
  if (status === 'pass') return 'text-emerald-700 dark:text-emerald-400'
  if (status === 'fail') return 'text-red-700 dark:text-red-400'
  if (status === 'error') return 'text-amber-700 dark:text-amber-400'
  return 'text-blue-700 dark:text-blue-400'
}
function dotClass(status: string): string {
  if (status === 'pass') return 'bg-emerald-500'
  if (status === 'fail') return 'bg-red-500'
  if (status === 'error') return 'bg-amber-500'
  return 'bg-blue-500'
}
function statusLabel(status: string): string {
  if (status === 'pass') return t('Passed')
  if (status === 'fail') return t('Failed')
  if (status === 'error') return t('Error')
  if (status === 'running') return t('Running…')
  return status
}
function exportUrl(item: CollectionResult, format: 'json' | 'csv' | 'html'): string {
  return `/api/v1/bruno/tests/${item.suiteId}/runs/${item.report.id}/export?format=${format}`
}

/** 預設展開沒通過的 collection；全過時展開第一個 */
function expandDefault(check: SuiteCheck | null): void {
  if (!check) { expanded.value = new Set(); return }
  const failing = check.collections.filter(item => item.report.status !== 'pass').map(item => item.report.id)
  expanded.value = new Set(failing.length ? failing : check.collections.slice(0, 1).map(item => item.report.id))
}
function select(key: string): void {
  picked.value = true
  selectedKey.value = key
  expandDefault(selected.value)
}
function toggle(id: string): void {
  const next = new Set(expanded.value)
  if (next.has(id)) next.delete(id); else next.add(id)
  expanded.value = next
}

async function load(more = false): Promise<void> {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const response = await $fetch<{ data: SuiteCheck[]; page: { nextCursor: string | null } }>(`/api/v1/monitors/${props.monitor.id}/audit-reports`, {
      query: { kind: 'bruno', limit: 20, ...(more && nextCursor.value ? { before: nextCursor.value } : {}) },
    })
    const rows = response.data || []
    checks.value = more ? [...checks.value, ...rows] : rows
    nextCursor.value = response.page?.nextCursor ?? null
    // 重新整理時保留目前選的那次（還在清單裡的話）；否則回到最新
    if (!more && (!picked.value || !rows.some(check => check.key === selectedKey.value))) {
      picked.value = false
      selectedKey.value = rows[0]?.key ?? null
      expandDefault(selected.value)
    }
  } catch (e: any) {
    error.value = e?.data?.message || t('Unable to load collection reports')
  } finally {
    loading.value = false
  }
}

onMounted(() => { void load() })
defineExpose({ load })
</script>
