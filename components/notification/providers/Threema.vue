<script setup lang="ts">
/**
 * Threema Gateway Notification Provider
 */

interface Config {
  threemaGatewayID?: string
  threemaRecipient?: string
  threemaSecret?: string
  threemaRecipientType?: string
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

const recipientTypeOptions = [
  { label: 'Threema ID', value: 'id' },
  { label: t('Phone Number'), value: 'phone' },
  { label: t('Email'), value: 'email' }
]
</script>

<template>
  <div class="space-y-4">
    <UFormField label="Gateway ID" required>
      <UInput
        v-model="localConfig.threemaGatewayID"
        placeholder="*XXXXXXX"
        required
      />
      <template #hint>
        <span class="text-xs text-gray-500">
          Your Threema Gateway ID (starts with *)
        </span>
      </template>
    </UFormField>

    <UFormField label="Gateway Secret" required>
      <UInput
        v-model="localConfig.threemaSecret"
        type="password"
        required
      />
    </UFormField>

    <UFormField :label="$t('Recipient Type')" required>
      <CommonAppSelect
        v-model="localConfig.threemaRecipientType"
        value-key="value"
        :items="recipientTypeOptions"
      />
    </UFormField>

    <UFormField :label="$t('Recipient')" required>
      <UInput
        v-model="localConfig.threemaRecipient"
        :placeholder="$t('Enter based on recipient type')"
        required
      />
    </UFormField>
  </div>
</template>
