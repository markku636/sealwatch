<script setup lang="ts">
/**
 * PushPlus (推送加) Notification Provider
 */

interface Config {
  pushplusToken?: string
  pushplusTemplate?: string
  pushplusTopic?: string
  pushplusChannel?: string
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

const templateOptions = [
  { label: 'HTML', value: 'html' },
  { label: t('Text'), value: 'txt' },
  { label: 'JSON', value: 'json' },
  { label: 'Markdown', value: 'markdown' }
]

const channelOptions = [
  { label: 'WeChat', value: 'wechat' },
  { label: 'Webhook', value: 'webhook' },
  { label: 'CP', value: 'cp' },
  { label: t('Mail'), value: 'mail' }
]
</script>

<template>
  <div class="space-y-4">
    <UFormField :label="$t('Token')" required>
      <UInput
        v-model="localConfig.pushplusToken"
        type="password"
        :placeholder="$t('Your PushPlus token')"
        required
      />
    </UFormField>

    <UFormField :label="$t('Template')">
      <CommonAppSelect
        v-model="localConfig.pushplusTemplate"
        value-key="value"
        :items="templateOptions"
      />
    </UFormField>

    <UFormField label="Topic (群組編碼)">
      <UInput
        v-model="localConfig.pushplusTopic"
        :placeholder="$t('Optional: Group topic code')"
      />
    </UFormField>

    <UFormField :label="$t('Channel')">
      <CommonAppSelect
        v-model="localConfig.pushplusChannel"
        value-key="value"
        :items="channelOptions"
      />
    </UFormField>
  </div>
</template>
