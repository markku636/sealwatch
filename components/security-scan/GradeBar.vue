<template>
  <div data-testid="security-grade-bar">
    <div v-if="totals.scanned" class="flex h-3 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700" role="img" :aria-label="summary">
      <span v-for="grade in presentGrades" :key="grade" :class="GRADE_BAR_COLORS[grade]" :style="{ width: `${(totals.byGrade[grade] / totals.scanned) * 100}%` }" />
    </div>
    <ul class="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-sm" :class="{ 'mt-0': !totals.scanned }">
      <li v-for="grade in SECURITY_OVERVIEW_GRADES" :key="grade" class="flex items-center gap-1.5" :data-testid="`security-grade-count-${grade}`">
        <span class="inline-block w-2.5 h-2.5 rounded-sm" :class="GRADE_BAR_COLORS[grade]" aria-hidden="true" />
        <span class="font-medium">{{ grade }}</span>
        <span class="text-secondary" data-testid="security-grade-count">{{ totals.byGrade[grade] }}</span>
      </li>
      <li v-if="totals.monitors > totals.scanned" class="text-secondary">{{ $t('Not scanned') }} {{ totals.monitors - totals.scanned }}</li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { SECURITY_OVERVIEW_GRADES, type SecurityOverviewTotals } from '#shared/security-overview'
import { GRADE_BAR_COLORS } from '~/utils/security-overview-ui'

interface SecurityGradeBarProps { totals: SecurityOverviewTotals }
const props = defineProps<SecurityGradeBarProps>()
const presentGrades = computed(() => SECURITY_OVERVIEW_GRADES.filter(grade => props.totals.byGrade[grade] > 0))
const summary = computed(() => SECURITY_OVERVIEW_GRADES.map(grade => `${grade}: ${props.totals.byGrade[grade]}`).join(', '))
</script>
