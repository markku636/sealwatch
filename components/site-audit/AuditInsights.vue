<script setup lang="ts">
/**
 * 網站健檢的分類分數＋問題清單（參考 Lighthouse 分類、Semrush／Ahrefs 的 Errors／Warnings／Notices 與 How to fix）。
 * 資料來自 report.insights（shared/audit-insights.ts）；舊報告沒有這欄就不顯示。
 */
import { INSIGHT_CATEGORIES, type AuditInsights, type InsightCategory, type InsightSeverity } from '#shared/audit-insights'

const props = defineProps<{ insights: AuditInsights | null | undefined; compact?: boolean }>()
const { t } = (useI18n as any)()

const categoryLabels: Record<InsightCategory, string> = {
  performance: 'Performance', seo: 'SEO', security: 'Security', bestPractices: 'Best practices',
}
const severityLabels: Record<InsightSeverity, string> = { error: 'Errors', warning: 'Warnings', notice: 'Notices' }

const category = ref<InsightCategory | 'all'>('all')
const severity = ref<InsightSeverity | 'all'>('all')

const issues = computed(() => (props.insights?.issues || []).filter(issue =>
  (category.value === 'all' || issue.category === category.value) && (severity.value === 'all' || issue.severity === severity.value)))
const totals = computed(() => {
  const all = props.insights?.issues || []
  return { error: all.filter(i => i.severity === 'error').length, warning: all.filter(i => i.severity === 'warning').length, notice: all.filter(i => i.severity === 'notice').length }
})
const tone = (score: number) => score >= 90 ? 'text-emerald-500' : score >= 50 ? 'text-amber-500' : 'text-red-500'
const ring = (score: number) => score >= 90 ? 'border-emerald-500' : score >= 50 ? 'border-amber-500' : 'border-red-500'
const badge = (value: InsightSeverity) => value === 'error' ? 'badge-danger' : value === 'warning' ? 'badge-warning' : 'badge-secondary'
const pickCategory = (value: InsightCategory) => { category.value = category.value === value ? 'all' : value }
</script>

<template>
  <section v-if="insights" class="space-y-3" data-testid="audit-insights">
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
      <button v-for="key in INSIGHT_CATEGORIES" :key="key" type="button" class="insight-card" :aria-pressed="category === key"
        :data-testid="`insight-category-${key}`" @click="pickCategory(key)">
        <span class="insight-score" :class="[tone(insights.categories[key].score), ring(insights.categories[key].score)]">{{ insights.categories[key].score }}</span>
        <span class="text-sm font-medium">{{ $t(categoryLabels[key]) }}</span>
        <span class="text-xs text-secondary">
          {{ $t('{errors} errors · {warnings} warnings · {notices} notices', { errors: insights.categories[key].errors, warnings: insights.categories[key].warnings, notices: insights.categories[key].notices }) }}
        </span>
      </button>
    </div>

    <template v-if="!compact">
      <div class="flex flex-wrap items-center gap-2" role="group" :aria-label="$t('Filter issues by severity')">
        <button type="button" class="btn small-btn" :class="severity === 'all' ? 'btn-primary' : 'btn-secondary'" :aria-pressed="severity === 'all'" @click="severity = 'all'">
          {{ $t('All') }} {{ insights.issues.length }}
        </button>
        <button v-for="key in (['error', 'warning', 'notice'] as const)" :key="key" type="button" class="btn small-btn" :class="severity === key ? 'btn-primary' : 'btn-secondary'"
          :aria-pressed="severity === key" :data-testid="`insight-severity-${key}`" @click="severity = key">
          {{ $t(severityLabels[key]) }} {{ totals[key] }}
        </button>
        <span v-if="category !== 'all'" class="text-xs text-secondary">
          {{ $t('Showing {category} only', { category: t(categoryLabels[category]) }) }}
          <button type="button" class="underline ml-1" @click="category = 'all'">{{ $t('Show all') }}</button>
        </span>
      </div>

      <p v-if="!insights.issues.length" class="text-sm text-emerald-500">{{ $t('No issues found on this page.') }}</p>
      <p v-else-if="!issues.length" class="text-sm text-secondary">{{ $t('No issues match this filter.') }}</p>
      <ul v-else class="space-y-2" data-testid="insight-issues">
        <li v-for="issue in issues" :key="issue.id" class="insight-issue" data-testid="insight-issue" :data-severity="issue.severity">
          <details>
            <summary class="flex flex-wrap items-center gap-2 cursor-pointer">
              <span class="badge" :class="badge(issue.severity)">{{ $t(severityLabels[issue.severity].slice(0, -1)) }}</span>
              <span class="font-medium text-sm">{{ $t(issue.title) }}</span>
              <span v-if="issue.value" class="text-xs font-mono text-secondary">{{ issue.value }}</span>
              <span class="ml-auto text-xs text-tertiary">{{ $t(categoryLabels[issue.category]) }}</span>
            </summary>
            <p class="text-sm text-secondary mt-2"><span class="font-medium">{{ $t('How to fix') }}:</span> {{ $t(issue.fix) }}</p>
          </details>
        </li>
      </ul>
      <p class="text-xs text-tertiary">{{ $t('Category scores use only the page already fetched (no extra requests) and do not change the overall score used by monitors.') }}</p>
    </template>
  </section>
</template>

<style scoped>
.insight-card { display: flex; flex-direction: column; align-items: center; gap: 0.25rem; padding: 0.75rem; border: 1px solid var(--ui-border); border-radius: 0.5rem; text-align: center; }
.insight-card[aria-pressed='true'] { outline: 2px solid var(--ui-primary); }
.insight-score { display: inline-flex; align-items: center; justify-content: center; width: 3rem; height: 3rem; border-radius: 9999px; border-width: 3px; font-size: 1.125rem; font-weight: 700; }
.small-btn { padding: 0.25rem 0.75rem; font-size: 0.8rem; min-height: 32px; }
.insight-issue { border: 1px solid var(--ui-border); border-radius: 0.5rem; padding: 0.5rem 0.75rem; }
</style>
