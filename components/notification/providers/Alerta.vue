<script setup lang="ts">
/**
 * Alerta Notification Provider
 */

interface Config {
  alertaAPIEndpoint?: string
  alertaAPIKey?: string
  alertaEnvironment?: string
  alertaAlertState?: string
  alertaRecoverState?: string
}

const config = defineModel<Config>({ default: () => ({}) })

const emit = defineEmits<{
  (e: 'update:modelValue', value: Config): void
}>()

const localConfig = computed({
  get: () => config.value,
  set: (value: Config) => emit('update:modelValue', value)
})
</script>

<template>
  <div class="space-y-4">
    <UFormField label="Alerta API Endpoint" required>
      <UInput
        v-model="localConfig.alertaAPIEndpoint"
        placeholder="https://alerta.example.com/api"
        required
      />
    </UFormField>

    <UFormField :label="$t('API Key')" required>
      <UInput
        v-model="localConfig.alertaAPIKey"
        type="password"
        required
      />
    </UFormField>

    <UFormField :label="$t('Environment')">
      <UInput
        v-model="localConfig.alertaEnvironment"
        placeholder="Production"
      />
    </UFormField>

    <UFormField :label="$t('Alert State')">
      <UInput
        v-model="localConfig.alertaAlertState"
        :placeholder="$t('open (default)')"
      />
    </UFormField>

    <UFormField :label="$t('Recover State')">
      <UInput
        v-model="localConfig.alertaRecoverState"
        :placeholder="$t('closed (default)')"
      />
    </UFormField>
  </div>
</template>
