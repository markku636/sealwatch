<script setup lang="ts">
/**
 * FlashDuty (閃值) Notification Provider
 */

interface Config {
  flashdutyIntegrationKey?: string
  flashdutySeverity?: string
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

const severityOptions = computed(() => [
  { label: t('Warning'), value: 'Warning' },
  { label: t('Critical'), value: 'Critical' },
  { label: t('Info'), value: 'Info' },
  { label: 'OK', value: 'OK' }
])
</script>

<template>
  <div class="space-y-4">
    <UFormField :label="$t('Integration Key')" required>
      <UInput
        v-model="localConfig.flashdutyIntegrationKey"
        type="password"
        :placeholder="$t('Your FlashDuty integration key')"
        required
      />
      <template #hint>
        <span class="text-xs text-gray-500">
          {{ $t('Get the integration key from FlashDuty service settings') }}
        </span>
      </template>
    </UFormField>

    <UFormField :label="$t('Severity')">
      <CommonAppSelect
        v-model="localConfig.flashdutySeverity"
        value-key="value"
        :items="severityOptions"
      />
    </UFormField>
  </div>
</template>
