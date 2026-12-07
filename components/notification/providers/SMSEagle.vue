<script setup lang="ts">
/**
 * SMSEagle Notification Provider
 */

interface Config {
  smseagleUrl?: string
  smseagleToken?: string
  smseagleRecipient?: string
  smseagleRecipientType?: string
  smseaglePriority?: number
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
  { label: t('Phone Number'), value: 'phone' },
  { label: t('Phonebook Group'), value: 'group' }
]

const priorityOptions = [
  { label: t('Normal'), value: 0 },
  { label: t('High'), value: 1 }
]
</script>

<template>
  <div class="space-y-4">
    <UFormField label="SMSEagle URL" required>
      <UInput
        v-model="localConfig.smseagleUrl"
        placeholder="https://smseagle.example.com"
        required
      />
    </UFormField>

    <UFormField :label="$t('Access Token')" required>
      <UInput
        v-model="localConfig.smseagleToken"
        type="password"
        required
      />
    </UFormField>

    <UFormField :label="$t('Recipient Type')">
      <CommonAppSelect
        v-model="localConfig.smseagleRecipientType"
        value-key="value"
        :items="recipientTypeOptions"
      />
    </UFormField>

    <UFormField :label="$t('Recipient')" required>
      <UInput
        v-model="localConfig.smseagleRecipient"
        :placeholder="$t('Phone number or group name')"
        required
      />
    </UFormField>

    <UFormField :label="$t('Priority')">
      <CommonAppSelect
        v-model="localConfig.smseaglePriority"
        value-key="value"
        :items="priorityOptions"
      />
    </UFormField>
  </div>
</template>
