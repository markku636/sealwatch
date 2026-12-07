<script setup lang="ts">
/**
 * SMSC Notification Provider
 */

interface Config {
  smscLogin?: string
  smscPassword?: string
  smscPhones?: string
  smscSenderName?: string
  smscCharset?: string
}

const config = defineModel<Config>({ default: () => ({}) })

const emit = defineEmits<{
  (e: 'update:modelValue', value: Config): void
}>()

const localConfig = computed({
  get: () => config.value,
  set: (value: Config) => emit('update:modelValue', value)
})

const charsetOptions = [
  { label: 'UTF-8', value: 'utf-8' },
  { label: 'KOI8-R', value: 'koi8-r' },
  { label: 'Windows-1251', value: 'windows-1251' }
]
</script>

<template>
  <div class="space-y-4">
    <UFormField :label="$t('Login')" required>
      <UInput
        v-model="localConfig.smscLogin"
        required
      />
    </UFormField>

    <UFormField :label="$t('Password')" required>
      <UInput
        v-model="localConfig.smscPassword"
        type="password"
        required
      />
    </UFormField>

    <UFormField :label="$t('Phone Numbers')" required>
      <UInput
        v-model="localConfig.smscPhones"
        :placeholder="$t('Comma-separated phone numbers')"
        required
      />
    </UFormField>

    <UFormField :label="$t('Sender Name')">
      <UInput
        v-model="localConfig.smscSenderName"
        :placeholder="$t('Your sender name')"
      />
    </UFormField>

    <UFormField :label="$t('Charset')">
      <CommonAppSelect
        v-model="localConfig.smscCharset"
        value-key="value"
        :items="charsetOptions"
      />
    </UFormField>
  </div>
</template>
