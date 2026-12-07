<script setup lang="ts">
/**
 * Cellsynt SMS Notification Provider
 */

interface Config {
  cellsyntUsername?: string
  cellsyntPassword?: string
  cellsyntDestination?: string
  cellsyntOrigintype?: string
  cellsyntOriginator?: string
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

const originTypeOptions = [
  { label: t('Numeric'), value: 'numeric' },
  { label: t('Alphanumeric'), value: 'alpha' },
  { label: t('Shortcode'), value: 'shortcode' }
]
</script>

<template>
  <div class="space-y-4">
    <UFormField :label="$t('Username')" required>
      <UInput
        v-model="localConfig.cellsyntUsername"
        required
      />
    </UFormField>

    <UFormField :label="$t('Password')" required>
      <UInput
        v-model="localConfig.cellsyntPassword"
        type="password"
        required
      />
    </UFormField>

    <UFormField :label="$t('Destination Number')" required>
      <UInput
        v-model="localConfig.cellsyntDestination"
        placeholder="+46700123456"
        required
      />
    </UFormField>

    <UFormField :label="$t('Originator Type')">
      <CommonAppSelect
        v-model="localConfig.cellsyntOrigintype"
        value-key="value"
        :items="originTypeOptions"
      />
    </UFormField>

    <UFormField :label="$t('Originator')">
      <UInput
        v-model="localConfig.cellsyntOriginator"
        placeholder="SealWatch"
      />
    </UFormField>
  </div>
</template>
