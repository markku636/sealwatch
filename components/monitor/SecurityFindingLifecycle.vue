<template>
  <div class="space-y-2" data-testid="finding-lifecycle">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h4 class="text-sm font-semibold">{{ $t('Finding lifecycle') }}</h4>
      <div class="flex flex-wrap gap-1" role="tablist" :aria-label="$t('Finding state')">
        <button v-for="tab in tabs" :key="tab.id" type="button" role="tab" class="lifecycle-tab" :class="{ active: state === tab.id }"
          :aria-selected="state === tab.id" :data-testid="`lifecycle-tab-${tab.id}`" @click="state = tab.id">
          {{ tab.label }}<span v-if="tab.id !== 'all'" class="ms-1 opacity-70">{{ counts[tab.id] ?? 0 }}</span>
        </button>
      </div>
    </div>
    <p v-if="stats && (stats.mttrHours !== null || Object.keys(stats.openBySeverity).length)" class="text-xs flex flex-wrap gap-3" data-testid="lifecycle-stats">
      <span v-for="severity in ['critical', 'high', 'medium', 'low', 'info'].filter(s => stats!.openBySeverity[s])" :key="severity">
        <span class="badge" :class="severityClass(severity)">{{ sevLabel(severity) }}</span> {{ $t('{count} open', { count: stats.openBySeverity[severity] }) }}
      </span>
      <span v-if="stats.mttrHours !== null" class="text-secondary">{{ $t('Mean time to fix: {duration} ({count} resolved)', { duration: formatHours(stats.mttrHours), count: stats.resolvedCount }) }}</span>
    </p>
    <p class="text-xs text-secondary">{{ $t('Each scheduled scan is matched against earlier ones: when a finding first appeared, whether it was fixed, and whether it came back. Accepted risks and false positives no longer fail the severity gate or trigger new-finding alerts; the score is unchanged.') }}</p>
    <p v-if="loading" class="text-sm text-secondary">{{ $t('Loading…') }}</p>
    <p v-else-if="!visible.length" class="text-sm text-secondary">{{ $t('No findings in this state.') }}</p>
    <div v-else class="overflow-x-auto">
      <table class="table text-sm">
        <thead>
          <tr>
            <th>{{ $t('Severity') }}</th>
            <th>{{ $t('Finding') }}</th>
            <th>{{ $t('First seen') }}</th>
            <th>{{ $t('Last seen') }}</th>
            <th>{{ $t('State') }}</th>
            <th v-if="canEdit" />
          </tr>
        </thead>
        <tbody>
          <template v-for="item in visible" :key="item.id">
            <tr data-testid="lifecycle-row">
              <td><span class="badge" :class="severityClass(item.severity)">{{ sevLabel(item.severity) }}</span></td>
              <td>
                <div class="font-medium">{{ findingTitle(item) }}</div>
                <div class="text-xs text-tertiary font-mono break-all">{{ item.rule }}</div>
                <details v-if="item.state !== 'resolved'" class="text-xs mt-1">
                  <summary class="cursor-pointer text-toned">{{ $t('Open issue') }}…</summary>
                  <SecurityScanFindingIssueActions :finding="issueOf(item)" :repo-url="issueRepo" @need-repo="needRepo = true" />
                  <p v-if="needRepo && !issueRepo" class="text-tertiary mt-1">{{ $t('Set your GitHub or GitLab project URL first') }} — {{ $t('Security scan') }}</p>
                </details>
              </td>
              <td class="whitespace-nowrap">{{ formatDate(item.firstSeenAt) }}</td>
              <td class="whitespace-nowrap">
                {{ formatDate(item.lastSeenAt) }}
                <div class="text-xs text-tertiary">{{ $t('Seen {count} times', { count: item.occurrences }) }}<template v-if="item.reopenedCount"> · {{ $t('Reopened {count}×', { count: item.reopenedCount }) }}</template></div>
              </td>
              <td>
                <span class="badge" :class="stateClass(item)" data-testid="lifecycle-state">{{ stateLabel(item) }}</span>
                <div v-if="item.state === 'resolved'" class="text-xs text-tertiary">{{ formatDate(item.resolvedAt) }}</div>
                <div v-if="item.state === 'triaged' && item.triageExpiresAt" class="text-xs text-tertiary">{{ $t('Until {date}', { date: formatDate(item.triageExpiresAt) }) }}</div>
                <div v-if="item.triageExpired" class="text-xs text-amber-500">{{ $t('Triage expired') }}</div>
                <div v-if="item.triageNote" class="text-xs text-secondary mt-1 max-w-xs break-words" :title="item.triageNote">“{{ item.triageNote }}”</div>
              </td>
              <td v-if="canEdit" class="whitespace-nowrap text-right">
                <template v-if="item.state === 'triaged'">
                  <button type="button" class="text-xs underline" :disabled="saving === item.id" @click="save(item, 'open')">{{ $t('Reopen') }}</button>
                </template>
                <template v-else-if="item.state === 'open'">
                  <button type="button" class="text-xs underline me-2" data-testid="lifecycle-accept" @click="startTriage(item, 'accepted')">{{ $t('Accept risk') }}</button>
                  <button type="button" class="text-xs underline" @click="startTriage(item, 'false_positive')">{{ $t('False positive') }}</button>
                </template>
              </td>
            </tr>
            <tr v-if="editing?.id === item.id">
              <td :colspan="canEdit ? 6 : 5">
                <form class="flex flex-wrap items-end gap-2" data-testid="lifecycle-form" @submit.prevent="save(item, editing.triage)">
                  <label class="flex-1 min-w-48 text-xs">
                    <span class="block text-secondary mb-1">{{ editing.triage === 'accepted' ? $t('Why is this risk accepted?') : $t('Why is this a false positive?') }}</span>
                    <input v-model="editing.note" type="text" maxlength="500" required class="input-field" data-testid="lifecycle-note" />
                  </label>
                  <label class="text-xs">
                    <span class="block text-secondary mb-1">{{ $t('Expires') }}</span>
                    <select v-model.number="editing.days" class="input-field" data-testid="lifecycle-expiry">
                      <option :value="30">{{ $t('In {days} days', { days: 30 }) }}</option>
                      <option :value="90">{{ $t('In {days} days', { days: 90 }) }}</option>
                      <option :value="365">{{ $t('In {days} days', { days: 365 }) }}</option>
                      <option :value="0">{{ $t('Never') }}</option>
                    </select>
                  </label>
                  <button type="submit" class="btn btn-primary btn-sm" :disabled="saving === item.id || !editing.note.trim()">{{ $t('Save') }}</button>
                  <button type="button" class="btn btn-secondary btn-sm" @click="editing = null">{{ $t('Cancel') }}</button>
                </form>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
interface LifecycleItem {
  id: number; key: string; rule: string; category: string; severity: string; title: string
  firstSeenAt: string; lastSeenAt: string; resolvedAt: string | null; occurrences: number; reopenedCount: number
  state: 'open' | 'resolved' | 'triaged'; triage: string; triageNote: string | null; triagedAt: string | null; triageExpiresAt: string | null; triageExpired: boolean
}
type StateTab = 'open' | 'resolved' | 'triaged' | 'all'

const props = defineProps<{ monitorId: number | string; canEdit: boolean; refreshKey?: string }>()
const { t, locale } = (useI18n as any)()
const { findingTitle, findingDetail, findingRecommendation } = useFindingText()
function sevLabel(severity: string): string {
  const labels: Record<string, string> = { critical: t('Critical'), high: t('High'), medium: t('Medium'), low: t('Low'), info: t('Info') }
  return labels[severity] || severity
}
// S11：排程掃描的發現也能開工單；專案網址與安全掃描頁共用（同一個瀏覽器設定）
const issueRepo = ref('')
const needRepo = ref(false)
onMounted(() => { try { issueRepo.value = localStorage.getItem('sealwatch.issueRepo') || '' } catch { /* 不能用 storage */ } })
function issueOf(item: LifecycleItem) {
  const base = { rule: item.rule, title: item.title, detail: '', recommendation: '' }
  const seen = t('First seen {first}; last seen {last}; seen {count} times.', { first: formatDate(item.firstSeenAt), last: formatDate(item.lastSeenAt), count: item.occurrences })
  const detail = findingDetail(base)
  return { title: findingTitle(base), detail: detail ? `${detail}\n\n${seen}` : seen, recommendation: findingRecommendation(base), severity: item.severity,
    category: item.category, location: {}, cwe: [], refs: [], key: item.key }
}
const toast = useToast()

const items = ref<LifecycleItem[]>([])
const counts = ref<Record<string, number>>({})
const stats = ref<{ openBySeverity: Record<string, number>; mttrHours: number | null; resolvedCount: number } | null>(null)
const loading = ref(false)
const state = ref<StateTab>('open')
const saving = ref<number | null>(null)
const editing = ref<{ id: number; triage: 'accepted' | 'false_positive'; note: string; days: number } | null>(null)

const tabs = computed(() => [
  { id: 'open' as const, label: t('Open') },
  { id: 'resolved' as const, label: t('Resolved') },
  { id: 'triaged' as const, label: t('Triaged') },
  { id: 'all' as const, label: t('All') },
])
const visible = computed(() => state.value === 'all' ? items.value : items.value.filter(item => item.state === state.value))

async function load() {
  loading.value = true
  try {
    const res = await $fetch<any>(`/api/v1/monitors/${props.monitorId}/security-findings`, { query: { state: 'all', limit: 500 } })
    items.value = res?.data || []
    counts.value = res?.counts || {}
    stats.value = res?.stats || null
  } catch {
    items.value = []
  } finally {
    loading.value = false
  }
}

function startTriage(item: LifecycleItem, triage: 'accepted' | 'false_positive') {
  editing.value = { id: item.id, triage, note: '', days: triage === 'accepted' ? 90 : 0 }
}

async function save(item: LifecycleItem, triage: string) {
  saving.value = item.id
  try {
    const days = editing.value?.id === item.id ? editing.value.days : 0
    await $fetch(`/api/v1/monitors/${props.monitorId}/security-findings/${item.id}`, {
      method: 'PATCH',
      body: triage === 'open' ? { triage: 'open' } : { triage, note: editing.value?.note.trim(), expiresAt: days ? new Date(Date.now() + days * 86_400_000).toISOString() : null },
    })
    editing.value = null
    await load()
  } catch (error: any) {
    toast.add({ title: error?.data?.message || t('Could not update the finding'), color: 'error' })
  } finally {
    saving.value = null
  }
}

function formatHours(hours: number): string {
  return hours < 48 ? t('{hours} h', { hours }) : t('{days} days', { days: Math.round(hours / 2.4) / 10 })
}
function formatDate(value: string | null): string {
  if (!value) return '—'
  try { return new Date(value).toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' }) } catch { return value }
}
function severityClass(severity: string) {
  return severity === 'critical' || severity === 'high' ? 'badge-danger' : severity === 'medium' ? 'badge-warning' : 'badge-secondary'
}
function stateLabel(item: LifecycleItem) {
  if (item.state === 'triaged') return item.triage === 'false_positive' ? t('False positive') : t('Risk accepted')
  return item.state === 'resolved' ? t('Resolved') : t('Open')
}
function stateClass(item: LifecycleItem) {
  return item.state === 'resolved' ? 'badge-success' : item.state === 'triaged' ? 'badge-secondary' : 'badge-danger'
}

watch(() => [props.monitorId, props.refreshKey], load, { immediate: true })
</script>

<style scoped>
.lifecycle-tab { font-size: 0.75rem; padding: 0.2rem 0.6rem; border-radius: 9999px; border: 1px solid var(--ui-border); color: var(--ui-text-toned); }
.lifecycle-tab.active { background: var(--ui-primary); border-color: var(--ui-primary); color: white; }
</style>
