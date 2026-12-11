<template>
  <div class="page-container">
    <div class="flex flex-wrap justify-between items-center gap-3 mb-6">
      <div>
        <h1 class="text-2xl font-bold text-gray-900 dark:text-gray-100">{{ $t('TLS certificates') }}</h1>
        <p class="text-gray-600 dark:text-gray-400">{{ $t('Certificates seen by HTTPS checks and Website Security audit scans, soonest expiry first.') }}</p>
      </div>
      <NuxtLink to="/monitors" class="btn btn-secondary">{{ $t('Back to Monitors') }}</NuxtLink>
    </div>

    <div class="flex flex-wrap gap-2 mb-4" role="group" :aria-label="$t('Filter certificates')">
      <button v-for="option in filters" :key="option.value" type="button" class="btn" :aria-pressed="filter === option.value"
        :class="filter === option.value ? 'btn-primary' : 'btn-secondary'" :data-testid="`cert-filter-${option.value}`" @click="setFilter(option.value)">
        {{ option.label }} <span class="ml-1 text-secondary">{{ counts[option.value] }}</span>
      </button>
    </div>

    <div class="card card-body">
      <div v-if="loading && !rows.length" class="py-8 text-center">{{ $t('Loading...') }}</div>
      <p v-else-if="error" role="alert" class="text-red-500">{{ error }}</p>
      <p v-else-if="!rows.length" class="text-secondary" data-testid="cert-empty">
        {{ counts.all ? $t('No certificates match this filter.') : $t('No certificate data yet. HTTPS monitors record their certificate after a successful check.') }}
      </p>
      <div v-else class="overflow-x-auto">
        <table class="table" data-testid="cert-table">
          <thead>
            <tr>
              <th>{{ $t('Monitor') }}</th><th>{{ $t('Host') }}</th><th>{{ $t('Common name') }}</th><th>{{ $t('Issuer') }}</th>
              <th>{{ $t('Expires') }}</th><th>{{ $t('Days left') }}</th><th>{{ $t('TLS grade') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id" data-testid="cert-row">
              <td>
                <NuxtLink :to="`/monitors/${row.id}`" class="link">{{ row.name }}</NuxtLink>
                <span v-if="!row.active" class="ml-2 text-xs text-secondary">{{ $t('Paused') }}</span>
              </td>
              <td class="text-sm text-secondary">{{ row.host || '—' }}</td>
              <td class="text-sm font-mono">{{ row.commonName || '—' }}</td>
              <td class="text-sm text-secondary max-w-xs truncate" :title="row.issuer">{{ issuerName(row.issuer) }}</td>
              <td class="text-sm whitespace-nowrap">{{ formatDate(row.validTo) }}</td>
              <td class="whitespace-nowrap">
                <span class="badge" :class="`badge-${certificateTone(row, expiryWindow)}`" data-testid="cert-days">
                  {{ row.expired ? $t('Expired') : $t('{days} d', { days: row.daysRemaining }) }}
                </span>
                <span v-if="row.selfSigned" class="ml-2 text-xs text-amber-500">{{ $t('Self-signed') }}</span>
                <span v-else-if="!row.valid && !row.expired" class="ml-2 text-xs text-amber-500">{{ $t('Not trusted') }}</span>
                <span v-if="row.stale" class="ml-2 text-xs text-secondary" :title="$t('The monitor changed or has not been checked recently; this may not be the current certificate.')">{{ $t('Not current') }}</span>
              </td>
              <td class="whitespace-nowrap text-sm" data-testid="cert-tls-grade">
                <template v-if="row.hasSecurityReport">
                  <span class="font-semibold">{{ row.tlsGrade || '—' }}</span>
                  <NuxtLink :to="`/monitors/${row.id}#security`" class="link ml-2 text-xs" data-testid="cert-security-report">{{ $t('Security report') }}</NuxtLink>
                </template>
                <span v-else class="text-secondary">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { certificateTone, commonNameOf, type CertificateFilter, type CertificateRow, type CertificateWindow } from '#shared/certificate-overview'

definePageMeta({ middleware: ['auth'] })
const { t, locale } = (useI18n as any)()
const route = useRoute()
const router = useRouter()

const rows = ref<CertificateRow[]>([])
const counts = ref<Record<CertificateFilter, number>>({ all: 0, soon: 0, expired: 0 })
// I6：天數由伺服器依「TLS 憑證到期通知」設定推導；載入前先用預設門檻 7／14／21 的結果
const expiryWindow = ref<CertificateWindow>({ soonDays: 21, urgentDays: 14 })
const loading = ref(false)
const error = ref('')
const filter = ref<CertificateFilter>(['soon', 'expired'].includes(String(route.query.filter)) ? route.query.filter as CertificateFilter : 'all')
const filters = computed(() => [
  { value: 'all' as const, label: t('All') },
  { value: 'soon' as const, label: t('Expiring within {days} days', { days: expiryWindow.value.soonDays }) },
  { value: 'expired' as const, label: t('Expired') },
])

useHead({ title: computed(() => t('TLS certificates')) })

const issuerName = (issuer: string) => commonNameOf(issuer) || /(?:^|,\s*)O=([^,]+)/.exec(issuer)?.[1] || issuer || '—'
const formatDate = (iso: string) => new Intl.DateTimeFormat(locale.value || 'en', { dateStyle: 'medium' }).format(new Date(iso))

const load = async () => {
  loading.value = true; error.value = ''
  try {
    const result = await $fetch<{ data: CertificateRow[]; counts: Record<CertificateFilter, number>; window?: CertificateWindow }>('/api/v1/monitors/certificates', { query: { filter: filter.value, limit: 500 } })
    rows.value = result.data; counts.value = result.counts
    if (result.window) expiryWindow.value = result.window
  } catch (failure: any) {
    error.value = failure?.data?.message || t('Failed to load certificates')
  } finally { loading.value = false }
}

const setFilter = (value: CertificateFilter) => {
  filter.value = value
  router.replace({ query: { ...route.query, filter: value === 'all' ? undefined : value } })
  load()
}

onMounted(load)
</script>
