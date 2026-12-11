<template>
  <!-- 試跑結果：分數、等級、風險、發現數、最嚴重一筆分欄顯示；原文收在下方（以前整串塞在一行） -->
  <div class="rounded-lg border p-3 text-sm" :class="tone" role="status" data-testid="trial-result">
    <p v-if="error" class="text-red-600 dark:text-red-400">{{ error }}</p>
    <template v-else-if="result">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span class="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">{{ $t('detailTrialTitle') }}</span>
        <span class="badge" :class="result.passed ? 'badge-success' : 'badge-danger'" data-testid="trial-result-status">{{ result.passed ? $t('Passed') : $t('Failed') }}</span>
        <span v-if="result.score !== null" class="font-semibold text-gray-900 dark:text-gray-100" data-testid="trial-result-score">
          <span class="tabular-nums text-lg">{{ result.score }}</span><span class="text-gray-500 dark:text-gray-400">/100</span>
        </span>
        <span v-if="result.grade" class="badge" :class="gradeBadgeClass(result.grade)" data-testid="trial-result-grade">{{ $t('Grade') }} {{ result.grade }}</span>
        <span v-if="result.riskLevel" class="badge" :class="severityBadgeClass(result.riskLevel)">{{ $t(riskLabelKey(result.riskLevel)) }}</span>
        <span v-if="result.findings !== null" class="text-gray-700 dark:text-gray-300" data-testid="trial-result-findings">{{ $t('detailTrialFindings', { count: result.findings }) }}</span>
        <span v-if="result.code" class="font-mono text-xs text-gray-500 dark:text-gray-400">{{ result.code }}</span>
      </div>
      <p v-if="result.top" class="mt-2 text-gray-700 dark:text-gray-300" data-testid="trial-result-top">
        {{ $t('detailTrialTop', { title: result.top }) }}
      </p>
      <details v-if="result.message" class="mt-2">
        <summary class="cursor-pointer text-xs text-gray-500 dark:text-gray-400">{{ $t('detailTrialRaw') }}</summary>
        <p class="mt-1 text-xs text-gray-600 dark:text-gray-400 break-words">{{ result.message }}</p>
      </details>
    </template>
  </div>
</template>

<script setup lang="ts">
import { gradeBadgeClass, riskLabelKey, severityBadgeClass } from '~/utils/security-overview-ui'
import type { TrialSummary } from '~/utils/monitor-detail'

const props = defineProps<{ result: TrialSummary | null; error?: string }>()
const tone = computed(() => props.error
  ? 'border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30'
  : 'border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-900/40')
</script>
