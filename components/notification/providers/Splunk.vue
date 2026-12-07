<script setup lang="ts">
/**
 * Splunk Notification Provider
 */

interface Config {
  splunkURL?: string
  splunkToken?: string
  splunkChannel?: string
  splunkSeverity?: string
}

const { t } = (useI18n as any)()

const config = defineModel<Config>({ default: () => ({}) })

const emit = defineEmits<{
  (e: 'update:modelValue', value: Config): void
}>()

const localConfig = computed({
  get: () => config.value,
  set: (value: Config) => emit('update:modelValue', value)
})

const severityOptions = [
  { label: t('Info'), value: 'info' },
  { label: t('Warning'), value: 'warning' },
  { label: t('Critical'), value: 'critical' }
]
</script>

<template>
  <div class="space-y-4">
    <UFormField label="Splunk HEC URL" required>
      <UInput
        v-model="localConfig.splunkURL"
        placeholder="https://splunk.example.com:8088/services/collector/event"
        required
      />
    </UFormField>

    <UFormField label="HEC Token" required>
      <UInput
        v-model="localConfig.splunkToken"
        type="password"
        required
      />
    </UFormField>

    <UFormField :label="$t('Channel (optional)')">
      <UInput
        v-model="localConfig.splunkChannel"
        :placeholder="$t('Channel GUID')"
      />
    </UFormField>

    <UFormField :label="$t('Severity')">
      <CommonAppSelect
        v-model="localConfig.splunkSeverity"
        value-key="value"
        :items="severityOptions"
      />
    </UFormField>
  </div>
</template>
