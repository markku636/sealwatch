<script setup lang="ts">
/**
 * Octopush SMS Notification Provider
 */

interface Config {
  octopushLogin?: string
  octopushApiKey?: string
  octopushToNumber?: string
  octopushFromNumber?: string
  octopushSmsType?: string
}

const config = defineModel<Config>({ default: () => ({}) })

const emit = defineEmits<{
  (e: 'update:modelValue', value: Config): void
}>()

const localConfig = computed({
  get: () => config.value,
  set: (value: Config) => emit('update:modelValue', value)
})

const smsTypeOptions = [
  { label: 'Premium SMS', value: 'sms_premium' },
  { label: 'Low Cost SMS', value: 'sms_low_cost' }
]
</script>

<template>
  <div class="space-y-4">
    <UFormField :label="$t('Login')" required>
      <UInput
        v-model="localConfig.octopushLogin"
        required
      />
    </UFormField>

    <UFormField :label="$t('API Key')" required>
      <UInput
        v-model="localConfig.octopushApiKey"
        type="password"
        required
      />
    </UFormField>

    <UFormField :label="$t('SMS Type')">
      <CommonAppSelect
        v-model="localConfig.octopushSmsType"
        value-key="value"
        :items="smsTypeOptions"
      />
    </UFormField>

    <UFormField :label="$t('From Number')">
      <UInput
        v-model="localConfig.octopushFromNumber"
        :placeholder="$t('Sender name or number')"
      />
    </UFormField>

    <UFormField :label="$t('To Number')" required>
      <UInput
        v-model="localConfig.octopushToNumber"
        placeholder="+33612345678"
        required
      />
    </UFormField>
  </div>
</template>
