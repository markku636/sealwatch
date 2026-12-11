<script setup lang="ts">
// 一次 Bruno collection 執行的逐步報告（狀態、HTTP、耗時、斷言 n/m 可展開、擷取變數名稱、錯誤碼）。
// 從 pages/bruno-tests/[id].vue 抽出（計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md §3.4 P2），
// 深層頁與監控詳情頁（BrunoSuiteRuns）共用。資料是 runReport() 的形狀：不含回應內容與擷取值。
const props = withDefaults(defineProps<{
  report: any
  /** 每列顯示「單步重跑」（只有 collection 深層頁有） */
  showRerun?: boolean
  rerunDisabled?: boolean
  rerunningIndex?: number | null
  /** 不顯示上方的狀態摘要列（呼叫端已經顯示時） */
  hideSummary?: boolean
}>(), { showRerun: false, rerunDisabled: false, rerunningIndex: null, hideSummary: false })
const emit = defineEmits<{ rerun: [stepIndex: number] }>()

const expandedSteps = ref<Set<number>>(new Set())
function toggleDetail(index: number): void {
  const next = new Set(expandedSteps.value)
  if (next.has(index)) next.delete(index); else next.add(index)
  expandedSteps.value = next
}
watch(() => props.report?.id, () => { expandedSteps.value = new Set() })

function statusClass(status: string | undefined): string {
  if (status === 'pass') return 'text-emerald-500'
  if (status === 'fail') return 'text-red-400'
  if (status === 'error' || status === 'CONFIG_ERROR') return 'text-amber-400'
  if (status === 'running') return 'text-blue-400'
  return 'text-secondary'
}
const steps = computed<any[]>(() => props.report?.steps || [])
const maxElapsed = computed(() => Math.max(1, ...steps.value.map((step: any) => Number(step.elapsedMs) || 0)))
function barWidth(ms: number): string { return `${Math.max(2, Math.round((Number(ms) || 0) / maxElapsed.value * 100))}%` }
const columns = computed(() => props.showRerun ? 9 : 8)
</script>

<template>
  <div class="space-y-3" data-testid="bruno-run-report">
    <div v-if="!hideSummary && report?.summary" class="flex flex-wrap items-center gap-2 text-sm">
      <span class="rounded px-2 py-0.5 text-xs font-semibold bg-[var(--bg-tertiary)]" :class="statusClass(report.status)">{{ report.status }}</span>
      <span>{{ $t('{passed} passed / {failed} failed / {skipped} skipped', { passed: report.summary.passed ?? 0, failed: report.summary.failed ?? 0, skipped: report.summary.skipped ?? 0 }) }}</span>
      <span class="text-secondary">· {{ report.summary.durationMs ?? 0 }} ms</span>
      <span v-if="report.summary.extractedNames?.length" class="text-xs text-secondary">
        · {{ $t('variables') }}: {{ report.summary.extractedNames.join(', ') }}
      </span>
    </div>
    <p v-if="!steps.length" class="text-sm text-secondary">{{ report?.summary?.error ? report.summary.error : '—' }}</p>
    <div v-else class="overflow-x-auto">
      <table class="table">
        <thead><tr><th>#</th><th>{{ $t('Name') }}</th><th>{{ $t('Status') }}</th><th>HTTP</th><th>{{ $t('Elapsed') }}</th><th>{{ $t('Assertions') }}</th><th>{{ $t('Extracted') }}</th><th>{{ $t('Error') }}</th><th v-if="showRerun"></th></tr></thead>
        <tbody>
          <template v-for="step in steps" :key="step.stepIndex">
            <tr data-testid="bruno-run-step">
              <td>{{ step.stepIndex + 1 }}</td>
              <td>{{ step.name }} <span class="text-xs text-secondary">{{ step.method }}</span></td>
              <td><span class="font-semibold" :class="statusClass(step.status)">{{ step.status }}</span></td>
              <td>{{ step.httpStatus ?? '—' }}</td>
              <td>
                <div class="text-xs">{{ step.elapsedMs }} ms</div>
                <div class="w-16 h-1 rounded bg-[var(--bg-tertiary)]" role="img" :aria-label="$t('{ms} milliseconds', { ms: step.elapsedMs })">
                  <div class="h-full rounded bg-[var(--uk-primary)]" :style="{ width: barWidth(step.elapsedMs) }"></div>
                </div>
              </td>
              <td class="text-xs">
                <button v-if="step.assertions?.rules?.length" type="button" class="link" @click="toggleDetail(step.stepIndex)">
                  {{ $t('{passed} / {total} passed', { passed: step.assertions.rules.filter((rule: any) => rule.passed).length, total: step.assertions.rules.length }) }} · {{ expandedSteps.has(step.stepIndex) ? $t('hide') : $t('details') }}
                </button>
                <template v-else>—</template>
              </td>
              <td class="text-xs text-secondary">{{ step.extractedNames?.length ? step.extractedNames.join(', ') : '—' }}</td>
              <td class="text-xs">{{ step.errorCode || '—' }}</td>
              <td v-if="showRerun" class="text-right">
                <button type="button" class="btn btn-secondary btn-sm" :disabled="rerunDisabled || rerunningIndex !== null"
                  :title="$t('Re-run step {index} alone (variables from earlier steps are empty)', { index: step.stepIndex + 1 })"
                  @click="emit('rerun', step.stepIndex)">
                  {{ rerunningIndex === step.stepIndex ? $t('Running…') : $t('Re-run') }}
                </button>
              </td>
            </tr>
            <tr v-if="expandedSteps.has(step.stepIndex) && step.assertions?.rules?.length">
              <td :colspan="columns" class="bg-[var(--bg-secondary)]">
                <table class="table text-xs">
                  <thead><tr><th>{{ $t('Rule') }}</th><th>{{ $t('Source') }}</th><th>{{ $t('Operator') }}</th><th>{{ $t('Actual') }}</th><th>{{ $t('Passed') }}</th><th>{{ $t('Reason') }}</th></tr></thead>
                  <tbody>
                    <tr v-for="rule in step.assertions.rules" :key="rule.ruleId">
                      <td class="font-mono">{{ rule.ruleId }}</td>
                      <td>{{ rule.source }}{{ rule.path ? ` ${rule.path}` : '' }}</td>
                      <td>{{ rule.operator }}</td>
                      <td class="font-mono">{{ rule.actual ?? '—' }}</td>
                      <td>{{ rule.passed ? $t('yes') : $t('no') }}</td>
                      <td>{{ rule.reason }}</td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </div>
</template>
