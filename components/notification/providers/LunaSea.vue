<script setup lang="ts">
/**
 * LunaSea Notification Provider
 */

interface Config {
  lunaseaTarget?: string
  lunaseaUserID?: string
  lunaseaDevice?: string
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

const targetOptions = computed(() => [
  { label: t('User'), value: 'user' },
  { label: t('Device'), value: 'device' }
])
</script>

<template>
  <div class="space-y-4">
    <UFormField :label="$t('Target Type')" required>
      <CommonAppSelect
        v-model="localConfig.lunaseaTarget"
        value-key="value"
        :items="targetOptions"
      />
    </UFormField>

    <UFormField v-if="localConfig.lunaseaTarget === 'user'" :label="$t('User ID')" required>
      <UInput
        v-model="localConfig.lunaseaUserID"
        :placeholder="$t('Your LunaSea User ID')"
        required
      />
    </UFormField>

    <UFormField v-if="localConfig.lunaseaTarget === 'device'" :label="$t('Device ID')" required>
      <UInput
        v-model="localConfig.lunaseaDevice"
        :placeholder="$t('Your Device ID')"
        required
      />
    </UFormField>
  </div>
</template>
