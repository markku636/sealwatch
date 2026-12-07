<script setup lang="ts">
/**
 * Pushy Notification Provider
 */

interface Config {
  pushyAPIKey?: string
  pushyToken?: string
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
    <UFormField :label="$t('API Key')" required>
      <UInput
        v-model="localConfig.pushyAPIKey"
        type="password"
        :placeholder="$t('Your Pushy Secret API Key')"
        required
      />
    </UFormField>

    <UFormField :label="$t('Device Token')" required>
      <UInput
        v-model="localConfig.pushyToken"
        :placeholder="$t('Device token from Pushy')"
        required
      />
    </UFormField>
  </div>
</template>
