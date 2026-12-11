<template>
  <div class="mt-3" data-testid="security-report-findings">
    <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
      <span class="text-sm font-medium">{{ $t('Findings') }} <span class="text-secondary">({{ findings.length }})</span></span>
      <CommonAppNativeSelect v-if="findings.length" v-model="severityFilter" class="select-field w-auto text-sm" :aria-label="$t('Filter findings by severity')" data-testid="security-findings-severity">
        <option value="all">{{ $t('All severities') }}</option>
        <option v-for="severity in presentSeverities" :key="severity" :value="severity">{{ $t(riskLabelKey(severity)) }} ({{ counts[severity] }})</option>
      </CommonAppNativeSelect>
    </div>
    <p v-if="!findings.length" class="text-sm text-secondary">{{ $t('No findings in this report.') }}</p>
    <ul v-else class="space-y-2">
      <li v-for="finding in visibleFindings" :key="finding.key || finding.rule" class="rounded-md border border-gray-200 dark:border-gray-700 p-2" data-testid="security-finding" :data-severity="finding.severity">
        <details>
          <summary class="flex flex-wrap items-start gap-2 cursor-pointer list-none">
            <span class="badge shrink-0" :class="severityBadgeClass(finding.severity)">{{ $t(riskLabelKey(finding.severity)) }}</span>
            <span class="font-medium min-w-0 break-words flex-1" data-testid="security-finding-title">{{ findingTitle(finding) }}</span>
            <span v-if="locationText(finding)" class="text-xs text-secondary font-mono break-all w-full sm:w-auto">{{ locationText(finding) }}</span>
          </summary>
          <div class="mt-2 space-y-2 text-sm">
            <p v-if="findingDetail(finding)" class="text-secondary">{{ findingDetail(finding) }}</p>
            <p v-if="findingRecommendation(finding)" data-testid="security-finding-recommendation">
              <span class="font-medium block">{{ $t('Recommendation') }}</span>{{ findingRecommendation(finding) }}
            </p>
            <p v-if="finding.cwe?.length || safeRefs(finding).length" class="flex flex-wrap gap-x-3 gap-y-1 text-xs">
              <a v-for="cwe in finding.cwe || []" :key="cwe" :href="cweUrl(cwe)" target="_blank" rel="noopener noreferrer" class="link">{{ cwe }}</a>
              <a v-for="ref in safeRefs(finding)" :key="ref" :href="ref" target="_blank" rel="noopener noreferrer" class="link break-all">{{ refLabel(ref) }}</a>
            </p>
          </div>
        </details>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { riskLabelKey, severityBadgeClass } from '~/utils/security-overview-ui'

interface ReportFinding {
  key?: string; rule?: string; severity: string; title?: string; detail?: string; recommendation?: string
  location?: { url?: string; host?: string; param?: string }; cwe?: string[]; refs?: string[]
}
interface SecurityReportFindingsProps { report: { findings?: ReportFinding[] } | null | undefined }
const props = defineProps<SecurityReportFindingsProps>()

const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low', 'info'] as const
const { findingTitle, findingDetail, findingRecommendation } = useFindingText()
const severityFilter = ref<string>('all')

const rank = (severity: string) => { const index = (SEVERITY_ORDER as readonly string[]).indexOf(severity); return index < 0 ? SEVERITY_ORDER.length : index }
// 嚴重度由高到低；同等級維持報告原順序
const findings = computed<ReportFinding[]>(() => (Array.isArray(props.report?.findings) ? props.report!.findings! : [])
  .map((finding, index) => ({ finding, index }))
  .sort((a, b) => rank(a.finding.severity) - rank(b.finding.severity) || a.index - b.index)
  .map(item => item.finding))
const counts = computed(() => findings.value.reduce<Record<string, number>>((acc, finding) => { acc[finding.severity] = (acc[finding.severity] || 0) + 1; return acc }, {}))
const presentSeverities = computed(() => SEVERITY_ORDER.filter(severity => counts.value[severity]))
const visibleFindings = computed(() => severityFilter.value === 'all' ? findings.value : findings.value.filter(finding => finding.severity === severityFilter.value))
watch(() => props.report, () => { severityFilter.value = 'all' })

function locationText(finding: ReportFinding): string {
  const location = finding.location || {}
  let text = ''
  if (location.url) { try { const url = new URL(location.url); text = `${url.host}${url.pathname}` } catch { text = location.url } }
  else if (location.host) text = location.host
  return location.param ? `${text}${text ? ' · ' : ''}${location.param}` : text
}
// 只放 http(s) 連結：報告內容來自被掃描的網站，不能讓 javascript: 之類的網址變成可點連結
function safeRefs(finding: ReportFinding): string[] {
  return (finding.refs || []).filter(ref => { try { return ['http:', 'https:'].includes(new URL(ref).protocol) } catch { return false } }).slice(0, 10)
}
function refLabel(ref: string): string { try { const url = new URL(ref); return `${url.host}${url.pathname.length > 1 ? url.pathname : ''}` } catch { return ref } }
function cweUrl(cwe: string): string {
  const id = /(\d+)/.exec(cwe)?.[1]
  return id ? `https://cwe.mitre.org/data/definitions/${id}.html` : 'https://cwe.mitre.org/'
}
</script>
