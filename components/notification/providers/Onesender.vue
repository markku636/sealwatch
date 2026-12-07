<script setup lang="ts">
/**
 * Onesender WhatsApp Notification Provider
 */

interface Config {
  onesenderURL?: string
  onesenderToken?: string
  onesenderRecipient?: string
  onesenderRecipientType?: string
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

const recipientTypeOptions = computed(() => [
  { label: t('Phone Number'), value: 'phone' },
  { label: t('Group ID'), value: 'group' }
])
</script>

<template>
  <div class="space-y-4">
    <UFormField :label="$t('Onesender API URL')" required>
      <UInput
        v-model="localConfig.onesenderURL"
        placeholder="https://api.onesender.id"
        required
      />
    </UFormField>

    <UFormField :label="$t('Token')" required>
      <UInput
        v-model="localConfig.onesenderToken"
        type="password"
        required
      />
    </UFormField>

    <UFormField :label="$t('Recipient Type')">
      <CommonAppSelect
        v-model="localConfig.onesenderRecipientType"
        value-key="value"
        :items="recipientTypeOptions"
      />
    </UFormField>

    <UFormField :label="$t('Recipient')" required>
      <UInput
        v-model="localConfig.onesenderRecipient"
        :placeholder="$t('Phone number or group ID')"
        required
      />
    </UFormField>
  </div>
</template>
