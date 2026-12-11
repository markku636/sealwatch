<script setup lang="ts">
import SuiteImportPanel, { type SuiteImportCreated } from '../../components/bruno/SuiteImportPanel.vue'

definePageMeta({ middleware: ['auth'] })
const { t } = (useI18n as any)()
const router = useRouter()
const toast = useToast()

function onCreated({ suite, run }: SuiteImportCreated): void {
  if (run) {
    toast.add({ title: t('Test {status}', { status: run.status }), description: t('{count} steps executed', { count: suite.steps }), color: run.status === 'pass' ? 'success' : 'error' })
  } else {
    toast.add({ title: t('Bruno test created'), description: t('{count} steps ready', { count: suite.steps }), color: 'success' })
  }
  router.push(`/bruno-tests/${suite.id}`)
}
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-semibold">{{ $t('New Bruno test') }}</h1>
      <p class="text-sm text-secondary">{{ $t('Upload .bru files (or paste one), preview, create, then press Run. No scripts—only simple JSON/header/response extraction is supported.') }}</p>
    </div>
    <SuiteImportPanel @created="onCreated" />
  </div>
</template>
