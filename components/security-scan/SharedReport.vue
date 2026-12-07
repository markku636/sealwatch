<template>
  <div class="space-y-4" data-testid="shared-security-report">
    <div class="flex flex-wrap items-center gap-3">
      <span class="text-3xl font-bold">{{ report.score }}<span class="text-base text-toned">/100</span></span>
      <span class="badge" :class="gradeClass">{{ report.grade }}</span>
      <span class="badge" :class="severityClass(report.riskLevel)">{{ $t('Risk: {level}', { level: sevLabel(report.riskLevel) }) }}</span>
      <span class="text-sm text-toned font-mono break-all">{{ report.finalUrl || report.url }}</span>
    </div>
    <div class="flex flex-wrap gap-3 text-sm">
      <span v-for="severity in severities" :key="severity" class="flex items-center gap-1">
        <span class="badge" :class="severityClass(severity)">{{ sevLabel(severity) }}</span> {{ counts[severity] || 0 }}
      </span>
    </div>
    <div v-if="report.tls" class="text-sm text-secondary">
      {{ $t('TLS configuration') }}: <span class="badge" :class="report.tls.grade.startsWith('A') ? 'badge-success' : 'badge-warning'">{{ report.tls.grade }}</span>
      <span v-if="report.tls.protocol" class="ms-2">{{ report.tls.protocol }}</span>
    </div>
    <div>
      <h3 class="text-sm font-semibold mb-2">{{ $t('Findings ({count})', { count: report.findings.length }) }}</h3>
      <p v-if="!report.findings.length" class="text-sm text-emerald-500">{{ $t('No findings.') }}</p>
      <ul class="space-y-2">
        <li v-for="finding in report.findings" :key="finding.key || finding.rule" class="finding-row" data-testid="shared-finding">
          <div class="flex flex-wrap items-center gap-2">
            <span class="badge" :class="severityClass(finding.severity)">{{ sevLabel(finding.severity) }}</span>
            <span class="font-medium">{{ findingTitle(finding) }}</span>
            <span class="text-xs text-tertiary font-mono">{{ finding.rule }}</span>
          </div>
          <p v-if="finding.detail" class="text-sm text-secondary mt-1">{{ findingDetail(finding) }}</p>
          <p v-if="finding.recommendation" class="text-sm text-emerald-600 dark:text-emerald-400 mt-1">{{ $t('Fix: {text}', { text: findingRecommendation(finding) }) }}</p>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
/** C11：安全掃描報告的唯讀檢視（公開分享頁用）。 */
const props = defineProps<{ report: any }>()
const { findingTitle, findingDetail, findingRecommendation } = useFindingText()
const severities = ['critical', 'high', 'medium', 'low', 'info']
const { t } = (useI18n as any)()
function sevLabel(severity: string): string {
  const labels: Record<string, string> = { critical: t('Critical'), high: t('High'), medium: t('Medium'), low: t('Low'), info: t('Info'), none: t('None') }
  return labels[severity] || severity
}
const counts = computed(() => {
  const result: Record<string, number> = {}
  for (const finding of props.report.findings || []) result[finding.severity] = (result[finding.severity] || 0) + 1
  return result
})
const gradeClass = computed(() => ['A', 'B'].includes(props.report.grade) ? 'badge-success' : props.report.grade === 'C' ? 'badge-warning' : 'badge-danger')
function severityClass(severity: string) {
  return severity === 'critical' || severity === 'high' ? 'badge-danger' : severity === 'medium' ? 'badge-warning' : severity === 'none' ? 'badge-success' : 'badge-secondary'
}
</script>

<style scoped>
.finding-row { border: 1px solid var(--border-color); border-radius: 0.5rem; padding: 0.6rem 0.8rem; }
</style>
