<template>
  <!-- TLS 憑證：有憑證時列細節；還沒取得時只留一行說明（以前是一大塊置中的空白卡片） -->
  <section class="card card-body" data-testid="monitor-certificate">
    <div class="flex items-center justify-between gap-3 mb-3">
      <h3 class="text-base font-semibold text-gray-900 dark:text-gray-100">{{ $t('TLS/SSL Certificate') }}</h3>
      <button type="button" class="btn btn-secondary px-2 py-1" :disabled="loading" :aria-label="$t('Refresh')" @click="emit('refresh')">
        <UIcon name="i-heroicons-arrow-path" class="w-4 h-4" :class="{ 'animate-spin': loading }" />
      </button>
    </div>

    <div v-if="loading && !info" class="flex items-center justify-center py-6">
      <div class="spinner w-6 h-6"></div>
    </div>

    <div v-else-if="info && info.hasCertificate" class="space-y-4">
      <div class="flex items-center gap-3">
        <div class="p-2.5 rounded-lg" :class="statusClass">
          <UIcon :name="statusIcon" class="w-6 h-6" />
        </div>
        <div>
          <div class="font-medium text-gray-900 dark:text-gray-100">
            {{ info.certificate.valid ? $t('Valid Certificate') : $t('Invalid Certificate') }}
          </div>
          <div class="text-sm" :class="certDaysTone(info.certificate.daysRemaining)">{{ daysMessage }}</div>
        </div>
      </div>

      <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 pt-3 border-t border-gray-200 dark:border-gray-700 text-sm">
        <div class="min-w-0">
          <dt class="text-xs text-gray-500 dark:text-gray-400 mb-0.5">{{ $t('Subject') }}</dt>
          <dd class="text-gray-700 dark:text-gray-300 font-mono break-all">{{ info.certificate.subject }}</dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-gray-500 dark:text-gray-400 mb-0.5">{{ $t('Issuer') }}</dt>
          <dd class="text-gray-700 dark:text-gray-300 font-mono break-all">{{ info.certificate.issuer }}</dd>
        </div>
        <div>
          <dt class="text-xs text-gray-500 dark:text-gray-400 mb-0.5">{{ $t('Valid From') }}</dt>
          <dd class="text-gray-700 dark:text-gray-300">{{ formatDate(info.certificate.validFrom) }}</dd>
        </div>
        <div>
          <dt class="text-xs text-gray-500 dark:text-gray-400 mb-0.5">{{ $t('Valid To') }}</dt>
          <dd class="text-gray-700 dark:text-gray-300">{{ formatDate(info.certificate.validTo) }}</dd>
        </div>
        <div>
          <dt class="text-xs text-gray-500 dark:text-gray-400 mb-0.5">{{ $t('Days Remaining') }}</dt>
          <dd class="font-bold" :class="certDaysTone(info.certificate.daysRemaining)">{{ $t('{count} days', { count: info.certificate.daysRemaining }) }}</dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-gray-500 dark:text-gray-400 mb-0.5">{{ $t('Fingerprint') }}</dt>
          <dd class="text-gray-700 dark:text-gray-300 font-mono truncate" :title="info.certificate.fingerprint">{{ info.certificate.fingerprint }}</dd>
        </div>
      </dl>

      <div v-if="info.certificate.subjectAltName?.length" class="pt-3 border-t border-gray-200 dark:border-gray-700">
        <div class="text-xs text-gray-500 dark:text-gray-400 mb-2">{{ $t('Subject Alternative Names') }}</div>
        <div class="flex flex-wrap gap-2">
          <span v-for="(san, idx) in info.certificate.subjectAltName" :key="idx" class="px-2 py-1 bg-gray-100 dark:bg-gray-700 rounded text-xs text-gray-700 dark:text-gray-300 font-mono">{{ san }}</span>
        </div>
      </div>
    </div>

    <p v-else class="flex items-start gap-2 text-sm text-gray-600 dark:text-gray-400">
      <UIcon name="i-heroicons-shield-exclamation" class="w-5 h-5 shrink-0 text-gray-400 dark:text-gray-500" />
      {{ info?.message ? $t(info.message) : $t('Unable to retrieve certificate information') }}
    </p>
  </section>
</template>

<script setup lang="ts">
import { certDaysTone } from '~/utils/monitor-detail'

const props = defineProps<{ info: any; loading: boolean }>()
const emit = defineEmits<{ (e: 'refresh'): void }>()
const { t } = (useI18n as any)()
const { format } = useDisplayTimezone()

const formatDate = (date: string | Date | null): string => date ? format(date) : t('N/A')
const statusClass = computed(() => {
  const days = props.info?.certificate?.daysRemaining
  if (typeof days !== 'number') return 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'
  if (days <= 7) return 'bg-red-100 text-red-600 dark:bg-red-600/20 dark:text-red-400'
  if (days <= 14) return 'bg-orange-100 text-orange-600 dark:bg-orange-600/20 dark:text-orange-400'
  if (days <= 30) return 'bg-amber-100 text-amber-600 dark:bg-yellow-600/20 dark:text-yellow-400'
  return 'bg-emerald-100 text-emerald-600 dark:bg-emerald-600/20 dark:text-emerald-400'
})
const statusIcon = computed(() => {
  const cert = props.info?.certificate
  if (!cert) return 'i-heroicons-shield-exclamation'
  if (cert.daysRemaining < 0 || !cert.valid) return 'i-heroicons-x-circle'
  if (cert.daysRemaining <= 14) return 'i-heroicons-exclamation-triangle'
  return 'i-heroicons-shield-check'
})
const daysMessage = computed(() => {
  const days = props.info?.certificate?.daysRemaining
  if (typeof days !== 'number') return t('Unknown')
  if (days < 0) return t('Expired {days} days ago', { days: Math.abs(days) })
  if (days === 0) return t('Expires today!')
  if (days === 1) return t('Expires tomorrow')
  return t('Expires in {days} days', { days })
})
</script>
